export interface RequestContext {
  readonly now: Date;
  readonly cors: Readonly<Record<string, string>>;
}

export type ModuleRouter = (request: Request, ctx: RequestContext) => Promise<Response | null>;
