import type { Point } from "@/modules/whiteboards/whiteboard-model";
import {
  cableStyle,
  type CableData,
} from "@/modules/whiteboards/whiteboard-rack";

const CABLE_END =
  "wb-cable-end wb-cable-live:pointer-events-none wb-cable-live:stroke-0 wb-cable-live:[transition:r_0.12s] wb-cable-highlight:[r:0.375rem] wb-cable-highlight:stroke-wb-port-highlight wb-cable-highlight:stroke-[0.15625rem]";

export function RackCable({
  cable,
  a,
  b,
  d,
}: {
  cable: CableData;
  a: Point;
  b: Point;
  d: string;
}) {
  // A cable: coloured by its type, its ends marked (highlighted
  // together while the cable is hovered or selected).
  const style = cableStyle(cable);
  return (
    <g>
      {/* A narrow hit area: cables lie on devices, whose ports stay clickable. */}
      <path
        className="wb-cable-hit"
        d={d}
        fill="none"
        stroke="transparent"
        strokeWidth={5}
      />
      <path
        className="wb-cable-line wb-cable-live:pointer-events-none wb-cable-live:[transition:stroke-width_0.12s] wb-cable-highlight:stroke-4 wb-cable-highlight:filter-wb-cable"
        d={d}
        fill="none"
        stroke={style.color}
        strokeWidth={style.width}
        strokeDasharray={style.dash}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        className={CABLE_END}
        cx={a.x}
        cy={a.y}
        r={2.4}
        fill={style.color}
        stroke={style.color}
      />
      <circle
        className={CABLE_END}
        cx={b.x}
        cy={b.y}
        r={2.4}
        fill={style.color}
        stroke={style.color}
      />
      {cable.label && (
        <foreignObject
          x={(a.x + b.x) / 2 - 60}
          y={(a.y + b.y) / 2 - 9}
          width={120}
          height={18}
          className="wb-cable-label-box wb-cable-live:pointer-events-none"
        >
          <div className="wb-connector-label wb-cable-label pointer-events-none">
            <span className="px-1 rounded-[0.25rem] font-semibold wb-light-canvas:bg-white wb-light-canvas:bg-position-[initial] wb-light-canvas:text-wb-cable-ink wb-light-canvas:shadow-wb-cable-label">
              {cable.label}
            </span>
          </div>
        </foreignObject>
      )}
    </g>
  );
}
