import { NextRequest,NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { parseMainConcept,mainConceptKey } from "@/lib/klivebox/mainConcept";

export async function PUT(request:NextRequest) {
  const session=await auth();
  if(session?.user.role!=="SUPER_ADMIN" || session.user.mfaRequired) return NextResponse.json({error:"권한이 없습니다."},{status:403});
  const input=await request.json().catch(()=>null);
  const value=parseMainConcept(input);
  if (input?.layout!==value.layout || input?.building!==value.building || input?.side!==value.side ||
      (value.layout==="building-v2" && input?.v2!==value.v2) || (input?.v2!==undefined && input.v2!==value.v2) ||
      (input?.v2Motion!==undefined && typeof input.v2Motion!=="boolean")) {
    return NextResponse.json({error:"메인 콘셉트 선택을 확인해 주세요."},{status:400});
  }
  if (input.v2Motion === undefined) {
    const prior = await prisma.setting.findUnique({where:{key:mainConceptKey},select:{value:true}});
    value.v2Motion = parseMainConcept(prior?.value).v2Motion;
  }
  const serialized=JSON.stringify(value);
  await prisma.setting.upsert({where:{key:mainConceptKey},create:{key:mainConceptKey,value:serialized},update:{value:serialized}});
  revalidatePath("/");
  revalidatePath("/admin/banners");
  revalidatePath("/building-tour/[floor]", "page");
  return NextResponse.json({ok:true});
}
