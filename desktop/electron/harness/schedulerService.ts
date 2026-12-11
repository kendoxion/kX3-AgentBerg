import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { PermissionMode, ScheduleCadence, ScheduledTask } from "../../shared/types/claudeCode";

function cadenceToMinutes(cadence: ScheduleCadence, customMinutes?: number): number {
  switch (cadence) {
    case "15m": return 15;
    case "1h": return 60;
    case "6h": return 360;
    case "daily": return 1440;
    case "custom_minutes": return Math.max(5, Math.min(10080, Math.floor(customMinutes ?? 60)));
  }
}

export class SchedulerService {
  private tasks: ScheduledTask[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly filePath: string,
    private readonly onTrigger: (task: ScheduledTask) => Promise<{ chatId: string }>,
    private readonly onChanged?: (tasks: ScheduledTask[]) => void,
  ) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    this.load();
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, 30_000);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  list(): ScheduledTask[] {
    return [...this.tasks].sort((a, b) => a.nextRunAt - b.nextRunAt);
  }

  create(input: {
    name: string;
    prompt: string;
    folderId?: string | null;
    agentId?: string | null;
    permissionMode?: PermissionMode;
    cadence: ScheduleCadence;
    intervalMinutes?: number;
  }): ScheduledTask {
    const mins = cadenceToMinutes(input.cadence, input.intervalMinutes);
    const now = Date.now();
    const task: ScheduledTask = {
      id: `task_${crypto.randomUUID().slice(0, 8)}`,
      name: input.name.trim() || "Scheduled task",
      prompt: input.prompt.trim(),
      folderId: input.folderId ?? null,
      agentId: input.agentId ?? null,
      permissionMode: input.permissionMode ?? "acceptEdits",
      cadence: input.cadence,
      intervalMinutes: mins,
      enabled: true,
      lastRunAt: null,
      nextRunAt: now + mins * 60_000,
      lastStatus: "idle",
      lastChatId: null,
      lastError: null,
      createdAt: now,
    };
    this.tasks.push(task);
    this.save();
    return task;
  }

  setEnabled(id: string, enabled: boolean): ScheduledTask[] {
    const t = this.tasks.find((x) => x.id === id);
    if (t) {
      t.enabled = enabled;
      if (enabled && t.nextRunAt < Date.now()) {
        t.nextRunAt = Date.now() + t.intervalMinutes * 60_000;
      }
      this.save();
    }
    return this.list();
  }

  remove(id: string): ScheduledTask[] {
    this.tasks = this.tasks.filter((x) => x.id !== id);
    this.save();
    return this.list();
  }

  async runNow(id: string): Promise<ScheduledTask | null> {
    const task = this.tasks.find((x) => x.id === id);
    if (!task) return null;
    task.lastStatus = "running";
    task.lastError = null;
    this.save();
    try {
      const res = await this.onTrigger(task);
      task.lastRunAt = Date.now();
      task.nextRunAt = task.lastRunAt + task.intervalMinutes * 60_000;
      task.lastStatus = "ok";
      task.lastChatId = res.chatId;
    } catch (err) {
      task.lastRunAt = Date.now();
      task.nextRunAt = task.lastRunAt + task.intervalMinutes * 60_000;
      task.lastStatus = "error";
      task.lastError = err instanceof Error ? err.message : String(err);
    }
    this.save();
    return task;
  }

  private async tick(): Promise<void> {
    const now = Date.now();
    for (const task of this.tasks) {
      if (!task.enabled || task.lastStatus === "running") continue;
      if (task.nextRunAt <= now) {
        await this.runNow(task.id);
      }
    }
  }

  private load(): void {
    if (!fs.existsSync(this.filePath)) return;
    try {
      const arr = JSON.parse(fs.readFileSync(this.filePath, "utf8")) as ScheduledTask[];
      if (Array.isArray(arr)) this.tasks = arr;
    } catch {
      this.tasks = [];
    }
  }

  private save(): void {
    fs.writeFileSync(this.filePath, JSON.stringify(this.tasks, null, 2), "utf8");
    this.onChanged?.(this.list());
  }
}
