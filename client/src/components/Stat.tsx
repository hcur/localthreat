import { fmt } from "~/lib/fmt";
import { Tooltip } from "~/components/Tooltip";
import { useTooltip } from "~/lib/tooltip";
import type { ReactNode } from "react";

export function Stat({
  value,
  style,
  tooltip,
}: {
  value: number | null | undefined;
  style?: Intl.NumberFormatOptions["style"];
  tooltip?: ReactNode;
}) {
  const context = useTooltip();

  if (value === null) {
    return "-";
  }

  if (value === undefined) {
    return "⋯";
  }

  return (
    <span
      className="font-mono"
      ref={context.refs.setReference} // eslint-disable-line react-hooks/refs
      onMouseOver={() => tooltip && context.open()}
      onMouseOut={() => tooltip && context.close()}
    >
      {fmt.number(value, { style })}
      {tooltip ? (
        <Tooltip context={context}>{tooltip}</Tooltip>
      ) : null}
    </span>
  );
}
