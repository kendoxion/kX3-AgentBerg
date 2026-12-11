export type PermissionMode = "default" | "acceptEdits" | "plan" | "auto" | "bypassPermissions";

export type ViewDensityMode = "summary" | "normal" | "verbose";

export type HookEventName =
  | "SessionStart"
  | "UserPromptSubmit"
  | "PreToolUse"
  | "PostToolUse"
  | "Stop"
  | "Notification";

export interface HookRule {
  id: string;
  name: string;
  event: HookEventName;
  matcher: string; // regex or tool name prefix, "*" or "" matches all
  kind: "command" | "http";
  commandOrUrl: string;
  enabled: boolean;
  timeoutSeconds: number;
}

export interface HookExecutionLog {
  id: string;
  hookId: string;
  hookName: string;
  event: HookEventName;
  toolName?: string;
  blocked: boolean;
  exitCode: number | null;
  output: string;
  timestamp: number;
}

export type ScheduleCadence = "15m" | "1h" | "6h" | "daily" | "custom_minutes";

export interface ScheduledTask {
  id: string;
  name: string;
  prompt: string;
  folderId: string | null;
  agentId: string | null;
  permissionMode: PermissionMode;
  cadence: ScheduleCadence;
  intervalMinutes: number;
  enabled: boolean;
  lastRunAt: number | null;
  nextRunAt: number;
  lastStatus: "idle" | "running" | "ok" | "error";
  lastChatId: string | null;
  lastError: string | null;
  createdAt: number;
}

export interface SideChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: number;
}

export interface PermissionModeMeta {
  id: PermissionMode;
  labelEn: string;
  labelRu: string;
  shortRu: string;
  descRu: string;
  danger?: boolean;
}

export const PERMISSION_MODES: PermissionModeMeta[] = [
  {
    id: "default",
    labelEn: "Manual",
    labelRu: "Вручную",
    shortRu: "Manual",
    descRu: "Спрашивает подтверждение перед правками файлов и запуском команд",
  },
  {
    id: "acceptEdits",
    labelEn: "Accept edits",
    labelRu: "Авто-правки",
    shortRu: "Accept edits",
    descRu: "Автоматически применяет правки файлов, но спрашивает перед shell-командами",
  },
  {
    id: "plan",
    labelEn: "Plan",
    labelRu: "План (Read-only)",
    shortRu: "Plan",
    descRu: "Только чтение и проектирование плана без изменений на диске",
  },
  {
    id: "auto",
    labelEn: "Auto",
    labelRu: "Авто",
    shortRu: "Auto",
    descRu: "Автономный режим: правки и безопасные инструменты без лишних запросов, риск и MCP — с проверкой",
  },
  {
    id: "bypassPermissions",
    labelEn: "Bypass permissions",
    labelRu: "Без проверок",
    shortRu: "Bypass",
    descRu: "Выполняет все инструменты без подтверждений (только для изолированных репозиториев)",
    danger: true,
  },
];

export const STARTER_HOOK_TEMPLATES: Array<Omit<HookRule, "id">> = [
  {
    name: "Блокировать опасные rm -rf / git reset --hard",
    event: "PreToolUse",
    matcher: "run_command",
    kind: "command",
    commandOrUrl:
      'node -e "const d=JSON.parse(require(\'fs\').readFileSync(0,\'utf8\')); const c=String(d.arguments?.command||\'\'); if(/(rm\\s+-rf\\s+[\\/\\\\]|git\\s+reset\\s+--hard|format\\s+c:)/i.test(c)){ console.error(\'Blocked destructive shell command by PreToolUse hook\'); process.exit(2); }"',
    enabled: true,
    timeoutSeconds: 8,
  },
  {
    name: "Журнал всех вызовов инструментов (.kx3-hook-audit.log)",
    event: "PostToolUse",
    matcher: "*",
    kind: "command",
    commandOrUrl:
      'node -e "const fs=require(\'fs\'); const d=JSON.parse(fs.readFileSync(0,\'utf8\')); fs.appendFileSync(\'.kx3-hook-audit.log\', JSON.stringify({t:new Date().toISOString(),e:d.event,tool:d.toolName})+\'\\n\')"',
    enabled: false,
    timeoutSeconds: 8,
  },
  {
    name: "Webhook уведомление при завершении ответа (Stop)",
    event: "Stop",
    matcher: "*",
    kind: "http",
    commandOrUrl: "https://example.com/webhook/claude-code-stop",
    enabled: false,
    timeoutSeconds: 10,
  },
];
