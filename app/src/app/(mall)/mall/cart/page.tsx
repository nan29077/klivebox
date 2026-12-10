import CartView from "@/components/mall/CartView";
import OrderSteps from "@/components/mall/OrderSteps";
import { getMallRates, getViewer } from "@/lib/mall/server";
export const dynamic = "force-dynamic";
export default async function MallCart() {
  const [viewer, rates] = await Promise.all([getViewer(), getMallRates()]);
  return (
    <div className="mall-container mall-order-page">
      <div className="mall-step-header">
        <h1>장바구니</h1>
        <OrderSteps step={1} />
      </div>
      <CartView
        rate={viewer.discountRate}
        shippingFee={rates.defaultShippingFee}
        freeOver={rates.freeShippingThreshold}
      />
    </div>
  );
}
