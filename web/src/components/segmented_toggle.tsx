import { Radio, RadioGroup } from "@headlessui/react";
import type { ReactNode } from "react";

export type toggle_choice<t extends string> = {
  readonly value: t;
  readonly label: string;
  readonly icon?: ReactNode;
};

export type segmented_toggle_props<t extends string> = {
  readonly label: string;
  readonly value: t;
  readonly choices: readonly toggle_choice<t>[];
  readonly on_change: (next_value: t) => void;
  readonly full_width?: boolean;
  readonly hide_label?: boolean;
};

function render_segmented_toggle<t extends string>(props: segmented_toggle_props<t>) {
  return (
    <div className={props.full_width ? "flex flex-col gap-1.5" : "flex items-center justify-between gap-2"}>
      {!props.hide_label && (
        <span className="shrink-0 text-xs font-medium text-slate-500">{props.label}</span>
      )}
      <RadioGroup
        value={props.value}
        onChange={props.on_change}
        aria-label={props.label}
        className={[
          "inline-flex rounded-lg bg-slate-100 p-0.5",
          props.full_width ? "grid w-full auto-cols-fr grid-flow-col" : "",
        ].join(" ")}
      >
        {props.choices.map((choice) => (
          <Radio
            key={choice.value}
            value={choice.value}
            className={({ checked }) =>
              [
                "inline-flex cursor-pointer select-none items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-all focus:outline-none",
                checked
                  ? "bg-white text-teal-700 shadow-xs ring-1 ring-black/5"
                  : "text-slate-600 hover:text-slate-900",
              ].join(" ")
            }
          >
            {choice.icon}
            <span className="truncate">{choice.label}</span>
          </Radio>
        ))}
      </RadioGroup>
    </div>
  );
}

export const segmented_toggle = {
  view: render_segmented_toggle,
};
