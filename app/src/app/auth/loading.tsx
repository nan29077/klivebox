import SellerdaLoader from "@/components/shared/SellerdaLoader";
export default function Loading() {
  return (
    <div className="sellerda-loading-screen" aria-busy="true">
      <SellerdaLoader size={96} />
    </div>
  );
}
