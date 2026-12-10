export const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
export const memberPrice = (list: number, rate: number) => list - Math.floor((Math.floor(list) * rate) / 100 + 1e-9);
