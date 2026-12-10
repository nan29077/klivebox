import KliveboxLoader from "./KliveboxLoader";
export default function PageLoader({ size = 96 }: { size?: number }) {
  return <KliveboxLoader size={size} />;
}
