import Link from "next/link";
import BrandLogo from "@/components/shared/BrandLogo";
export const metadata = { title: "로그인·가입" };
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <main className="klb-auth"><header style={{padding: "18px 5vw", borderBottom: "1px solid #e3e5ed", background: "white"}}><Link href="/"><BrandLogo className="h-8 w-auto" /></Link></header>{children}</main>;
}
