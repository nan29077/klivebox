import KliveboxLoader from "@/components/shared/KliveboxLoader";
export default function Loading() {
  return (
    <div className="klivebox-loading-screen" aria-busy="true">
      <KliveboxLoader size={96} />
    </div>
  );
}
