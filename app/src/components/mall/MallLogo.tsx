import BrandLogo from "@/components/shared/BrandLogo";

/** 폐쇄몰(K 브랜드몰) 전용 로고. */
export default function MallLogo({
  className = "h-8 w-auto",
  tone = "light",
}: {
  className?: string;
  tone?: "light" | "dark";
}) {
  return <BrandLogo variant={tone} className={className} alt="K-livebox 브랜드몰" />;
}
