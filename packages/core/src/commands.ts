/** Command registry (docs/PLAN.md §7.1). Menus, buttons, keymaps and command search all run commands by id. */
import { compileWhen, type WhenContext } from './when';

export interface Command<A = any> {
  id: string;
  title: string;
  /** Context expression; the command is disabled (and its keys pass through) when it is false. */
  when?: string;
  run(args: A, ctx: WhenContext): unknown;
}

export class CommandRegistry {
  private cmds = new Map<string, Command>();

  constructor(private context: () => WhenContext = () => ({})) {}

  /** Add a command. Returns a function that removes it again. A later command with the same id replaces the earlier one. */
  register<A>(cmd: Command<A>): () => void {
    this.cmds.set(cmd.id, cmd);
    return () => {
      if (this.cmds.get(cmd.id) === cmd) this.cmds.delete(cmd.id);
    };
  }

  get(id: string): Command | undefined {
    return this.cmds.get(id);
  }

  list(): Command[] {
    return [...this.cmds.values()];
  }

  enabled(id: string, ctx: WhenContext = this.context()): boolean {
    const c = this.cmds.get(id);
    return !!c && compileWhen(c.when)(ctx);
  }

  /** Run a command if it exists and is enabled. Returns whether it ran, and its result. */
  run(id: string, args?: unknown): { ran: boolean; result?: unknown } {
    const ctx = this.context();
    const c = this.cmds.get(id);
    if (!c || !compileWhen(c.when)(ctx)) return { ran: false };
    return { ran: true, result: c.run(args, ctx) };
  }
}
