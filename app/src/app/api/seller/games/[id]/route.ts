import { command } from "@/lib/gameSeller";
type Context = { params: Promise<{ id: string }> };
export const PATCH = (req: Request, c: Context) => command(req, c);
export const DELETE = (req: Request, c: Context) => command(req, c, "delete");
