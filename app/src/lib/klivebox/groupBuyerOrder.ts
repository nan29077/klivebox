import { prisma } from "@/lib/prisma";
import { publicStore } from "./group";
import { groupViewer } from "./groupMembers";
export async function ownedGroupOrder(slug:string,id:string) {
  const store=await publicStore(slug);
  const viewer=store ? await groupViewer(store) : null;
  if (!store || !viewer || viewer.member.blocked) return null;
  return prisma.mallOrder.findFirst({where:{id,userId:viewer.user.id,groupSellerId:store.sellerId},
    select:{id:true,userId:true,groupSellerId:true,orderNumber:true}});
}
