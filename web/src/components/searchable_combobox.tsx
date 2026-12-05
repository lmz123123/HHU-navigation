import {
  Combobox,
  ComboboxButton,
  ComboboxInput,
  ComboboxOption,
  ComboboxOptions,
} from "@headlessui/react";
import { Check, ChevronDown, X } from "lucide-react";
import { useState } from "react";

export type combobox_item<t extends number> = {
  readonly id: t;
  readonly label: string;
  readonly subtitle?: string;
};

const input_cls =
  "w-full rounded-[10px] border border-[#cfd8d0] bg-white py-2 pl-3 text-sm text-[#1e302d] outline-none transition focus:border-[#22644f] focus:ring-2 focus:ring-[#22644f]/20";

function filter_items<t extends number>(
  items: readonly combobox_item<t>[],
  query: string,
): readonly combobox_item<t>[] {
  const trimmed = query.trim();
  if (trimmed.length === 0) return items;
  return items.filter(
    (item) => item.label.includes(trimmed) || (item.subtitle?.includes(trimmed) ?? false),
  );
}

function render_dropdown_options<t extends number>(items: readonly combobox_item<t>[]) {
  return (
    <ComboboxOptions className="absolute z-30 mt-1 max-h-60 w-full overflow-auto rounded-[10px] border border-[#dce3d9] bg-white py-1 shadow-lg empty:invisible">
      {items.length === 0 ? (
        <div className="px-3 py-2 text-xs text-[#546a62]">无匹配项</div>
      ) : (
        items.map((item) => (
          <ComboboxOption
            key={item.id}
            value={item.id}
            className={({ focus, selected }) =>
              `flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-sm ${
                focus ? "bg-[#edf4ef] text-[#184b40]" : "text-[#1e302d]"
              } ${selected ? "font-semibold" : "font-normal"}`
            }
          >
            {({ selected }) => (
              <>
                <span className="truncate">{item.label}</span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {item.subtitle && <span className="text-xs text-[#697f77]">{item.subtitle}</span>}
                  {selected && <Check className="h-4 w-4 text-[#22644f]" />}
                </span>
              </>
            )}
          </ComboboxOption>
        ))
      )}
    </ComboboxOptions>
  );
}

function render_single_combobox<t extends number>(props: {
  readonly label: string;
  readonly placeholder: string;
  readonly items: readonly combobox_item<t>[];
  readonly selected: t | null;
  readonly on_select: (next: t | null) => void;
  readonly allow_clear?: boolean;
}) {
  const [query, set_query] = useState("");

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label className="text-xs font-medium text-[#546a62]">{props.label}</label>
      <Combobox
        value={props.selected}
        onChange={(next_id) => {
          set_query("");
          props.on_select(next_id);
        }}
        onClose={() => set_query("")}
      >
        <div className="relative">
          <ComboboxInput
            aria-label={props.label}
            placeholder={props.placeholder}
            displayValue={(id: t | null) => (id !== null ? props.items[id]!.label : "")}
            onChange={(event) => set_query(event.target.value)}
            className={`${input_cls} pr-14`}
          />
          <div className="absolute inset-y-0 right-1.5 flex items-center gap-0.5">
            {props.allow_clear && props.selected !== null && (
              <button
                type="button"
                aria-label={`清除${props.label}`}
                onClick={() => props.on_select(null)}
                className="rounded p-1 text-[#546a62] hover:bg-[#edf3ee]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            <ComboboxButton className="rounded p-1 text-[#546a62] hover:bg-[#edf3ee]">
              <ChevronDown className="h-4 w-4" />
            </ComboboxButton>
          </div>
          {render_dropdown_options(filter_items(props.items, query))}
        </div>
      </Combobox>
    </div>
  );
}

function render_multi_combobox<t extends number>(props: {
  readonly label: string;
  readonly placeholder: string;
  readonly items: readonly combobox_item<t>[];
  readonly selected_ids: readonly t[];
  readonly on_change: (next_ids: readonly t[]) => void;
}) {
  const [query, set_query] = useState("");

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label className="text-xs font-medium text-[#546a62]">{props.label}</label>
      <Combobox
        multiple
        value={[...props.selected_ids]}
        onChange={(next_ids) => {
          set_query("");
          props.on_change(next_ids);
        }}
        onClose={() => set_query("")}
      >
        <div className="relative">
          <ComboboxInput
            aria-label={props.label}
            placeholder={props.placeholder}
            value={query}
            onChange={(event) => set_query(event.target.value)}
            className={`${input_cls} pr-9`}
          />
          <ComboboxButton className="absolute inset-y-0 right-1.5 flex items-center rounded p-1 text-[#546a62] hover:bg-[#edf3ee]">
            <ChevronDown className="h-4 w-4" />
          </ComboboxButton>
          {render_dropdown_options(filter_items(props.items, query))}
        </div>
      </Combobox>

      {props.selected_ids.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {props.selected_ids.map((id, idx) => {
            const label = props.items[id]!.label;
            return (
              <span
                key={id}
                className="inline-flex items-center gap-1 rounded-full bg-[#f4efe4] px-2.5 py-1 text-xs font-medium text-[#7b4f0b]"
              >
                <span className="font-bold">{idx + 1}.</span>
                <span>{label}</span>
                <button
                  type="button"
                  aria-label={`移除途经点 ${label}`}
                  onClick={() => props.on_change(props.selected_ids.filter((item) => item !== id))}
                  className="rounded-full p-0.5 hover:bg-[#e5d8bd]"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}

export const searchable_combobox = {
  single: render_single_combobox,
  multi: render_multi_combobox,
};
