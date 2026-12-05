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
  "w-full rounded-lg border border-slate-200 bg-white py-2 pl-3 text-[13px] text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15";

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

function find_label<t extends number>(items: readonly combobox_item<t>[], id: t | null): string {
  if (id === null) return "";
  return items.find((item) => item.id === id)?.label ?? "";
}

function render_dropdown_options<t extends number>(items: readonly combobox_item<t>[]) {
  return (
    <ComboboxOptions className="absolute z-40 mt-1.5 max-h-60 w-full overflow-auto rounded-xl border border-slate-200 bg-white py-1 shadow-xl ring-1 ring-black/5 empty:invisible">
      {items.length === 0 ? (
        <div className="px-3 py-2.5 text-xs text-slate-400">无匹配项</div>
      ) : (
        items.map((item) => (
          <ComboboxOption
            key={item.id}
            value={item.id}
            className={({ focus, selected }) =>
              `flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-[13px] ${
                focus ? "bg-teal-50 text-teal-900" : "text-slate-700"
              } ${selected ? "font-semibold text-teal-800" : "font-normal"}`
            }
          >
            {({ selected }) => (
              <>
                <span className="truncate">{item.label}</span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {item.subtitle && <span className="text-[11px] text-slate-400">{item.subtitle}</span>}
                  {selected && <Check className="h-3.5 w-3.5 text-teal-600" />}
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
  readonly hide_label?: boolean;
}) {
  const [query, set_query] = useState("");

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      {!props.hide_label && (
        <label className="text-xs font-medium text-slate-500">{props.label}</label>
      )}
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
            displayValue={(id: t | null) => find_label(props.items, id)}
            onChange={(event) => set_query(event.target.value)}
            className={`${input_cls} pr-14`}
          />
          <div className="absolute inset-y-0 right-1 flex items-center gap-0.5">
            {props.allow_clear && props.selected !== null && (
              <button
                type="button"
                aria-label={`清除${props.label}`}
                onClick={() => props.on_select(null)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            <ComboboxButton className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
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
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex items-center justify-between">
        <label className="text-xs font-medium text-slate-500">{props.label}</label>
        {props.selected_ids.length > 0 && (
          <button
            type="button"
            onClick={() => props.on_change([])}
            className="text-[11px] font-medium text-slate-400 hover:text-slate-600"
          >
            清空
          </button>
        )}
      </div>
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
          <ComboboxButton className="absolute inset-y-0 right-1 flex items-center rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
            <ChevronDown className="h-4 w-4" />
          </ComboboxButton>
          {render_dropdown_options(filter_items(props.items, query))}
        </div>
      </Combobox>

      {props.selected_ids.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {props.selected_ids.map((id, idx) => {
            const label = find_label(props.items, id);
            return (
              <span
                key={id}
                className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800"
              >
                <span className="font-semibold text-amber-600">{idx + 1}</span>
                <span>{label}</span>
                <button
                  type="button"
                  aria-label={`移除途经点 ${label}`}
                  onClick={() => props.on_change(props.selected_ids.filter((item) => item !== id))}
                  className="rounded-full p-0.5 text-amber-600 hover:bg-amber-100"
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
