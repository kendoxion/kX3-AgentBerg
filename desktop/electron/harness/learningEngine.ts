import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { MemoryStore } from "../db/memoryStore";

export interface TrajectoryRecord {
  id: string;
  chatId: string;
  taskCategory: string;
  prompt: string;
  modelId: string;
  providerId: string;
  toolSequence: string[];
  outcome: "verified_pass" | "completed" | "failed" | "corrected";
  userRating: number;
  chosenResponse: string;
  rejectedResponse?: string | null;
  lessonDistilled?: string | null;
  createdAt: number;
}

interface TrajectoryRow {
  id: string;
  chatId: string;
  taskCategory: string;
  prompt: string;
  modelId: string;
  providerId: string;
  toolSequenceJson: string;
  outcome: string;
  userRating: number;
  chosenResponse: string;
  rejectedResponse: string | null;
  lessonDistilled: string | null;
  createdAt: number;
}

function rowToRec(r: TrajectoryRow): TrajectoryRecord {
  let seq: string[] = [];
  try { seq = JSON.parse(r.toolSequenceJson) as string[]; } catch { seq = []; }
  return {
    id: r.id,
    chatId: r.chatId,
    taskCategory: r.taskCategory,
    prompt: r.prompt,
    modelId: r.modelId,
    providerId: r.providerId,
    toolSequence: seq,
    outcome: (r.outcome as TrajectoryRecord["outcome"]) || "completed",
    userRating: r.userRating,
    chosenResponse: r.chosenResponse,
    rejectedResponse: r.rejectedResponse,
    lessonDistilled: r.lessonDistilled,
    createdAt: r.createdAt,
  };
}

export class LearningEngine {
  constructor(
    private readonly db: DatabaseSync,
    private readonly memories?: MemoryStore,
  ) {}

  recordTrajectory(input: Omit<TrajectoryRecord, "id" | "createdAt">): TrajectoryRecord {
    const id = `traj_${crypto.randomUUID().slice(0, 10)}`;
    const createdAt = Date.now();
    this.db
      .prepare(
        `INSERT INTO trajectories (
          id, chatId, taskCategory, prompt, modelId, providerId, toolSequenceJson,
          outcome, userRating, chosenResponse, rejectedResponse, lessonDistilled, createdAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.chatId,
        input.taskCategory,
        input.prompt.slice(0, 8000),
        input.modelId,
        input.providerId,
        JSON.stringify(input.toolSequence.slice(0, 40)),
        input.outcome,
        input.userRating ?? 0,
        input.chosenResponse.slice(0, 16000),
        input.rejectedResponse ? input.rejectedResponse.slice(0, 16000) : null,
        input.lessonDistilled ?? null,
        createdAt,
      );

    // Auto-distill high-signal verified trajectories into long-term semantic memory for future few-shot guidance
    if (this.memories && input.outcome === "verified_pass" && input.lessonDistilled?.trim()) {
      void this.memories.save(
        "LONG_TERM",
        `[Lesson:${input.taskCategory}] ${input.prompt.slice(0, 64)}`,
        input.lessonDistilled.trim(),
      );
    }

    return { ...input, id, createdAt };
  }

  listTrajectories(limit = 200): TrajectoryRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM trajectories ORDER BY createdAt DESC LIMIT ?")
      .all(limit) as unknown as TrajectoryRow[];
    return rows.map(rowToRec);
  }

  rateTrajectory(id: string, rating: number): void {
    this.db.prepare("UPDATE trajectories SET userRating = ? WHERE id = ?").run(rating, id);
  }

  /**
   * Retrieves top matching distilled lessons to inject as compact few-shot guidance for smaller/local models.
   */
  async retrieveFewShotHints(query: string, limit = 2): Promise<string[]> {
    if (!this.memories) return [];
    const hits = await this.memories.search(query, limit * 2);
    return hits
      .filter((h) => h.item.title.startsWith("[Lesson:") && h.score > 0.15)
      .slice(0, limit)
      .map((h) => `${h.item.title}: ${h.item.content.slice(0, 360)}`);
  }

  exportDataset(format: "openai_jsonl" | "sharegpt_json" | "dpo_jsonl"): string {
    const items = this.listTrajectories(1000).filter(
      (t) => t.outcome === "verified_pass" || t.outcome === "completed" || t.userRating > 0,
    );

    if (format === "openai_jsonl") {
      return items
        .map((t) =>
          JSON.stringify({
            messages: [
              { role: "system", content: `Task category: ${t.taskCategory}` },
              { role: "user", content: t.prompt },
              { role: "assistant", content: t.chosenResponse },
            ],
          }),
        )
        .join("\n");
    }

    if (format === "sharegpt_json") {
      const payload = items.map((t) => ({
        id: t.id,
        category: t.taskCategory,
        conversations: [
          { from: "human", value: t.prompt },
          { from: "gpt", value: t.chosenResponse },
        ],
      }));
      return JSON.stringify(payload, null, 2);
    }

    // DPO preference pairs
    const dpo = items.filter((t) => t.rejectedResponse && t.rejectedResponse.trim().length > 0);
    return dpo
      .map((t) =>
        JSON.stringify({
          prompt: t.prompt,
          chosen: t.chosenResponse,
          rejected: t.rejectedResponse,
        }),
      )
      .join("\n");
  }

  generateOllamaModelfile(baseModel: string, systemPrompt: string): string {
    const escaped = systemPrompt.replace(/"""/g, '\\"\\"\\"');
    return [
      `FROM ${baseModel || "qwen2.5-coder:14b"}`,
      "PARAMETER temperature 0.4",
      "PARAMETER top_p 0.9",
      "PARAMETER num_ctx 32768",
      `SYSTEM """\n${escaped}\n"""`,
    ].join("\n");
  }

  generateUnslothLoRaScript(baseModel: string, datasetFilename = "kx3_training.jsonl"): string {
    return [
      "# Auto-generated by InvokerKX3 Desktop Learning Engine (Unsloth LoRA)",
      "from datasets import load_dataset",
      "from unsloth import FastLanguageModel",
      "from trl import SFTTrainer",
      "from transformers import TrainingArguments",
      "",
      `model, tokenizer = FastLanguageModel.from_pretrained("${baseModel || "unsloth/Qwen2.5-Coder-7B-Instruct-bnb-4bit"}", max_seq_length=8192, load_in_4bit=True)`,
      "model = FastLanguageModel.get_peft_model(model, r=16, target_modules=['q_proj','k_proj','v_proj','o_proj','gate_proj','up_proj','down_proj'], lora_alpha=16)",
      `dataset = load_dataset("json", data_files="${datasetFilename}", split="train")`,
      "trainer = SFTTrainer(model=model, tokenizer=tokenizer, train_dataset=dataset, args=TrainingArguments(per_device_train_batch_size=2, gradient_accumulation_steps=4, max_steps=120, learning_rate=2e-4, output_dir='kx3-lora-out'))",
      "trainer.train()",
      "model.save_pretrained_gguf('kx3-lora-gguf', tokenizer, quantization_method='q4_k_m')",
    ].join("\n");
  }
}
