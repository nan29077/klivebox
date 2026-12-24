import type { Prisma } from "@/generated/prisma";
import { isNameCardPath, nameCardPath } from "./nameCardShared";

type Edited = { name?: string; basePrice?: unknown; thumbnail?: string | null };

/**
 * 말로 등록한 상품을 수정 화면에서 고칠 때 상품명·가격 카드를 맞춘다.
 *  - 이름·가격이 바뀌면 카드 그림 주소를 새로 만든다(예전 주소는 오래 캐시돼 있다).
 *  - 사진을 모두 지우면 카드로 돌아간다. 셀러가 넣은 실제 사진은 건드리지 않는다.
 * data.thumbnail 을 고치고, 함께 저장할 사진 목록을 돌려준다(images 가 null 이면 저장된 목록만 바로 고친다).
 */
export async function editVoiceImages(
  tx: Prisma.TransactionClient,
  product: { id: string; name: string; basePrice: unknown; thumbnail: string | null },
  data: Edited,
  images: string[] | null,
): Promise<string[] | null> {
  const next = data.thumbnail === undefined ? product.thumbnail : data.thumbnail;
  if (next && !isNameCardPath(next)) return images;
  const same = (data.name === undefined || data.name === product.name)
    && (data.basePrice === undefined || Number(data.basePrice) === Number(product.basePrice));
  if (next && same) return images;
  const card = nameCardPath(product.id);
  data.thumbnail = card;
  if (images) {
    const list = images.map((url) => (isNameCardPath(url) ? card : url));
    return list.includes(card) ? list : [card, ...list];
  }
  if (next) await tx.productImage.updateMany({ where: { productId: product.id, url: next }, data: { url: card } });
  return null;
}
