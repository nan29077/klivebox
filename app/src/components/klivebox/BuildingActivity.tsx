import { Pause, Play } from "lucide-react";
import css from "./building.module.css";

const levels = ["upper", "middle", "lobby"];

export default function BuildingActivity() {
  return <div className={css.activity}>
    <div className={css.interior} aria-hidden="true">
      {levels.map(level => <div className={css.windowWalk} data-level={level} key={level}>
        <span><img src="/klivebox/building-facades/walkers.webp" width={96} height={208} alt="" /></span>
      </div>)}
    </div>
    <label className={css.motionButton} title="창가 움직임 일시정지">
      <input className="sr-only" type="checkbox" aria-label="창가 움직임 일시정지" />
      <Pause className={css.pause} size={12} aria-hidden="true" />
      <Play className={css.play} size={12} aria-hidden="true" />
      <span>창가 움직임</span>
    </label>
  </div>;
}
