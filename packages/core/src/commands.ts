/**
 * Command registry (docs/PLAN.md §7.1). Menus, buttons, keymaps and command search all run commands by id. It knows
 * which command is running, so an Undo step can say which call made it.
 */
import type { CommandCall } from '@chimerikal/plugin-api';
import { compileWhen, type WhenContext } from './when';

export interface Command<A = any> {
  id: string;
  title: string;
  /** Who registered it, such as an Editor type's title. Shown in the Undo History. */
  module?: string;
  /** Context expression; the command is disabled (and its keys pass through) when it is false. */
  when?: string;
  run(args: A, ctx: WhenContext): unknown;
}

export class CommandRegistry {
  /** Newest last: the newest command with an id is the one that runs. */
  private cmds = new Map<string, Command[]>();
  private stack: CommandCall[] = [];

  constructor(private context: () => WhenContext = () => ({})) {}

  /** Add a command. Returns a function that removes it again. A later command with the same id hides the earlier one until it is removed. */
  register<A>(cmd: Command<A>): () => void {
    this.cmds.set(cmd.id, [...(this.cmds.get(cmd.id) ?? []), cmd]);
    return () => {
      const left = (this.cmds.get(cmd.id) ?? []).filter(c => c !== cmd);
      if (left.length) this.cmds.set(cmd.id, left);
      else this.cmds.delete(cmd.id);
    };
  }

  get(id: string): Command | undefined {
    return this.cmds.get(id)?.at(-1);
  }

  list(): Command[] {
    return [...this.cmds.keys()].map(id => this.get(id)!);
  }

  enabled(id: string, ctx: WhenContext = this.context()): boolean {
    const c = this.get(id);
    return !!c && compileWhen(c.when)(ctx);
  }

  /** The call running now. When one command runs another, it is the inner one: the most specific call. */
  get running(): CommandCall | undefined {
    return this.stack.at(-1);
  }

  /** Run a command if it exists and is enabled. Returns whether it ran, and its result. */
  run(id: string, args?: unknown): { ran: boolean; result?: unknown } {
    const ctx = this.context();
    const c = this.get(id);
    if (!c || !compileWhen(c.when)(ctx)) return { ran: false };
    this.stack.push({ command: id, title: c.title, module: c.module ?? 'App', ...(args === undefined ? {} : { args: structuredClone(args) }) });
    try {
      return { ran: true, result: c.run(args, ctx) };
    } finally {
      this.stack.pop();
    }
  }
}
