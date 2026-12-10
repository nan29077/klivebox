import css from "./building.module.css";

const levels = ["upper", "middle", "lobby"];

export default function BuildingActivity() {
  return <div className={css.activity}>
    <div className={css.interior} aria-hidden="true">
      {levels.map(level => <div className={css.windowWalk} data-level={level} key={level}>
        <span><img src="/klivebox/building-facades/walkers.webp" width={96} height={208} alt="" /></span>
      </div>)}
    </div>
  </div>;
}
