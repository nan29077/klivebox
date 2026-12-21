import { command } from "@/lib/gameSeller";
export const POST = (req: Request, c: { params: Promise<{ id: string }> }) => command(req, c, "announce");
