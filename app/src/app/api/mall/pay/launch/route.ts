import { getSessionUser } from "@/lib/mall/server";
import { launchMallPayment } from "@/lib/mall/paymentLaunch";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  return launchMallPayment(request,{userId:(await getSessionUser())?.id});
}
