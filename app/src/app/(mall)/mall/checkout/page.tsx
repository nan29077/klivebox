import { Suspense } from "react";
import CheckoutView from "@/components/mall/CheckoutView";
import OrderSteps from "@/components/mall/OrderSteps";
import { getViewer, mallReady } from "@/lib/mall/server";
export const dynamic = "force-dynamic";
export default async function MallCheckout() {
  const [viewer, ready] = await Promise.all([getViewer(), mallReady()]);
  return (
    <div className="mall-container mall-order-page">
      <div className="mall-step-header">
        <h1>주문·결제</h1>
        <OrderSteps step={2} />
      </div>
      <Suspense>
        <CheckoutView
          loggedIn={!!viewer.user}
          isMember={!!viewer.member || !ready}
          demo={!ready}
        />
      </Suspense>
    </div>
  );
}
