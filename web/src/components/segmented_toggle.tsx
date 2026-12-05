import { Radio, RadioGroup } from "@headlessui/react";

export type toggle_choice<t extends string> = {
  readonly value: t;
  readonly label: string;
};

export type segmented_toggle_props<t extends string> = {
  readonly label: string;
  readonly value: t;
  readonly choices: readonly toggle_choice<t>[];
  readonly on_change: (next_value: t) => void;
};

function render_segmented_toggle<t extends string>(props: segmented_toggle_props<t>) {
  return (
    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
      <span className="text-sm font-semibold text-[#1e302d]">{props.label}</span>
      <RadioGroup
        value={props.value}
        onChange={props.on_change}
        aria-label={props.label}
        className="inline-flex max-w-full overflow-hidden rounded-[10px] border border-[#dce4dd] bg-white"
      >
        {props.choices.map((choice) => (
          <Radio
            key={choice.value}
            value={choice.value}
            className={({ checked }) =>
              [
                "cursor-pointer select-none px-3 py-1.5 text-[13px] font-medium transition-colors focus:outline-none",
                checked
                  ? "bg-[#22644f] text-white"
                  : "bg-white text-[#1e302d] hover:bg-[#edf3ee]",
              ].join(" ")
            }
          >
            {choice.label}
          </Radio>
        ))}
      </RadioGroup>
    </div>
  );
}

export const segmented_toggle = {
  view: render_segmented_toggle,
};
