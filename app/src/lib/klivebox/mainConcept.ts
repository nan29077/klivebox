import { findBuildingV2, type BuildingV2Id } from "./buildingV2";
import { regularDesign, type RegularId } from "./regular";

export const mainConceptKey="klivebox.mainConcept";
export const facadeHeight=1100;

export const buildingDesigns=[
  {id:"atrium",name:"성수 쇼룸",material:"건축 실사",color:"#e6bb87",width:980,activity:true},
  {id:"brick",name:"연남 편집숍",material:"라이프스타일 실사",color:"#d59a87",width:1023,activity:false},
  {id:"arcade",name:"한남 라이프숍",material:"부티크 실사",color:"#d9c3ab",width:1043,activity:false},
  {id:"cobalt",name:"온에어 스튜디오",material:"스튜디오 실사",color:"#aab5de",width:1000,activity:true},
  {id:"cascade",name:"수채화 주말 마켓",material:"수채화",color:"#c8cce7",width:954,activity:false},
  {id:"loft",name:"클레이 타운",material:"라벤더 클레이",color:"#c5b3e5",width:1083,activity:false},
  {id:"copper",name:"햇살 상점가",material:"셀 애니메이션",color:"#e2d193",width:1014,activity:false},
  {id:"wave",name:"테라코타 공방",material:"3D 클레이 미니어처",color:"#d69b7d",width:968,activity:false},
  {id:"hanok",name:"노을 한옥 방송국",material:"시네마 애니메이션",color:"#d6b2cb",width:845,activity:false},
  {id:"observatory",name:"저녁 시계 쇼윈도",material:"야경 미니어처",color:"#d6c1a7",width:980,activity:false},
] as const;

export const sideScenes=[
  {id:"dawn",name:"새벽 골목"},{id:"courtyard",name:"정원 아트리움"},{id:"market",name:"황혼의 시장"},
  {id:"night",name:"블루 아워"},{id:"terrace",name:"루프탑 가든"},{id:"harbor",name:"바닷가 장터"},
  {id:"spring",name:"봄날의 거리"},{id:"desert",name:"사암 플라자"},{id:"studio",name:"스튜디오 거리"},{id:"orchard",name:"제주 과수원"},
] as const;

export const defaultConcept={layout:"scroll",building:"atrium",side:"market",v2:"seongsu",v2Motion:true,regular:"spring"} as const;
export type MainConcept={layout:"scroll"|"building"|"building-v2"|"regular";building:typeof buildingDesigns[number]["id"];side:typeof sideScenes[number]["id"];v2:BuildingV2Id;v2Motion:boolean;regular:RegularId};

export function parseMainConcept(raw:unknown):MainConcept {
  let value=raw as Partial<MainConcept> | null;
  if(typeof raw==="string"){try {value=JSON.parse(raw);} catch {value=null;}}
  return {
    layout:value?.layout==="building" || value?.layout==="building-v2" || value?.layout==="regular" ? value.layout : "scroll",
    regular:regularDesign(value?.regular)?.id ?? defaultConcept.regular,
    building:buildingDesigns.find(d=>d.id===value?.building)?.id ?? defaultConcept.building,
    side:sideScenes.find(d=>d.id===value?.side)?.id ?? defaultConcept.side,
    v2:findBuildingV2(value?.v2)?.id ?? defaultConcept.v2,
    v2Motion:typeof value?.v2Motion === "boolean" ? value.v2Motion : defaultConcept.v2Motion
  };
}
export const sideImage=(id:MainConcept["side"])=>"/klivebox/building-sides/"+id+".webp";
export const facadeImage=(id:MainConcept["building"],size:"full"|"thumb"="full")=>`/klivebox/building-facades/${id}${size==="thumb"?"-thumb":""}.webp`;
