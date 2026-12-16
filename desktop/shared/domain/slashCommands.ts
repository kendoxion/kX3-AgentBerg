export interface SlashCommandDef {
  name: string;
  descEn: string;
  descRu: string;
  builtinAction?: "compact" | "revert" | "project" | "goal" | "doctor" | "caveman";
}

export const BUILTIN_SLASH_COMMANDS: SlashCommandDef[] = [
  { name: "plan", descEn: "Read-only structured planning before edits", descRu: "Режим планирования (read-only) перед правками" },
  { name: "debug", descEn: "Auto Debugger: trace errors to root cause", descRu: "Авто-отладчик: анализ ошибок до первопричины" },
  { name: "harness", descEn: "Autonomous Plan → Inspect → Execute → Verify loop", descRu: "Автономный цикл Harness: План → Инспекция → Код → Проверка" },
  { name: "creator", descEn: "Creator Mode: design & hot-install a SKILL.md", descRu: "Creator Mode: создать и установить навык SKILL.md" },
  { name: "project", descEn: "Create or bind a project folder", descRu: "Создать или привязать папку проекта", builtinAction: "project" },
  { name: "search", descEn: "Live web search with verified citations", descRu: "Живой веб-поиск с проверенными источниками" },
  { name: "deep", descEn: "Multi-source deep research & structured takeaways", descRu: "Глубокий многоисточниковый анализ с выводами" },
  { name: "code", descEn: "Production-ready code with edge-case handling", descRu: "Чистый продакшн-код с обработкой краевых случаев" },
  { name: "summary", descEn: "Concise bullet summary & key action items", descRu: "Краткое резюме и ключевые действия" },
  { name: "translate", descEn: "Natural translation preserving tone & terminology", descRu: "Естественный перевод с сохранением стиля и терминов" },
  { name: "goal", descEn: "Autonomous Goal Loop with GoalJudge verification", descRu: "Автономный цикл цели (/goal) с проверкой результата", builtinAction: "goal" },
  { name: "doctor", descEn: "Run full environment, Git, MCP & Higgsfield diagnostics", descRu: "Диагностика среды, Git, MCP, Higgsfield и тулчейна", builtinAction: "doctor" },
  { name: "caveman", descEn: "Toggle Caveman terse replies (off / lite / full / ultra)", descRu: "Сжатые ответы Caveman (off / lite / full / ultra)", builtinAction: "caveman" },
  { name: "compact", descEn: "Compact chat context into a handoff summary", descRu: "Сжать контекст чата в компактное резюме", builtinAction: "compact" },
  { name: "revert", descEn: "Review & rollback agent file changes", descRu: "Просмотр и откат изменений файлов агентом", builtinAction: "revert" },
];

export function projectNameFromSlash(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed.toLowerCase().startsWith("/project ")) return null;
  const name = trimmed.slice("/project ".length).trim();
  return name.length > 0 ? name : null;
}

export function slugifyProjectName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9а-яё]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || `project-${Date.now().toString(36)}`;
}

export function expandSlashPrompt(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.startsWith("/")) return text;
  const space = trimmed.indexOf(" ");
  if (space <= 1) return text;
  const cmd = trimmed.slice(1, space).toLowerCase();
  const body = trimmed.slice(space + 1).trim();
  if (!body) return text;

  switch (cmd) {
    case "plan":
      return (
        "Enter Plan Mode (read-only planning before any edits): " +
        "1) Inspect the workspace with index_project, grep_files, and read_file (do NOT modify files yet), " +
        "2) Write an ordered, verifiable step-by-step plan using todo_write and progress_tracker(action='init'), " +
        "3) Present risks, affected files, and wait for user approval before implementing.\n\nGoal: " +
        body
      );
    case "debug":
      return (
        "Enter Auto Debugger Mode: " +
        "1) Analyze the error/stack trace using auto_debug and inspect recent changes with git_diff, " +
        "2) Identify the verified root cause before editing, " +
        "3) Apply the minimal fix and verify with tests/commands.\n\nIssue: " +
        body
      );
    case "harness":
      return (
        "Enter Autonomous Agent Harness Mode (Plan → Inspect → Execute → Verify): " +
        "1) Index & plan with index_project, todo_write, and progress_tracker, " +
        "2) Inspect workspace/code or APIs with grep_files, git_diff, read_file, http_request, run_command or run_python, " +
        "3) Diagnose failures with auto_debug and verify every edit/result before finishing, 4) Report verified output clearly.\n\nTask: " +
        body
      );
    case "ultra":
      return (
        "Enter ULTRA CODEX Mode: " +
        "1) Survey codebase via index_project, grep_files, and lsp_diagnostics; " +
        "2) Split independent tasks across spawn_parallel_subagents (with use_worktree=true when editing separate modules); " +
        "3) Apply collision-safe hash_patch_file / multi_edit_files edits; " +
        "4) Resolve every LSP diagnostic and execute real build/test verification before completing.\n\nTask: " +
        body
      );
    case "creator":
      return (
        "Enter Creator Mode: design a clean, reusable SKILL.md workflow and hot-install it with create_skill " +
        "(with accurate trigger description, step-by-step instructions, and optional helper file) for: " +
        body
      );
    case "search":
      return `Search the web for current, verified information with clickable sources: ${body}`;
    case "deep":
      return `Perform a deep, structured multi-source analysis with citations and key takeaways on: ${body}`;
    case "code":
      return `Provide clean, production-ready code with brief explanation and edge-case handling for: ${body}`;
    case "summary":
      return `Summarize concisely into clear bullet points and key action items:\n\n${body}`;
    case "translate":
      return `Translate naturally while preserving tone, formatting, and terminology:\n\n${body}`;
    default:
      return text;
  }
}
