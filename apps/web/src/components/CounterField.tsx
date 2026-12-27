import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface CounterFieldProps {
  value: number | "";
  onChange: (value: number | "") => void;
  disabled?: boolean;
  inputClassName?: string;
  id?: string;
}

export function CounterField({
  value,
  onChange,
  disabled,
  inputClassName,
  id,
  label,
  incrementLabel,
}: CounterFieldProps & { label: string; incrementLabel: string }) {
  const increment = () => onChange((typeof value === "number" ? value : 0) + 1);

  return (
    <div className="flex items-center gap-2">
      <Input
        id={id}
        type="number"
        min={0}
        step={1}
        placeholder="0"
        value={value === "" ? "" : value}
        onChange={(e) => {
          const v = e.target.value;
          if (v === "") onChange("");
          else {
            const n = parseInt(v, 10);
            if (Number.isInteger(n) && n >= 0) onChange(n);
          }
        }}
        disabled={disabled}
        className={cn("w-full max-w-[8rem]", inputClassName)}
        aria-label={label}
      />
      <Button
        type="button"
        variant="outline"
        size="icon"
        onClick={increment}
        disabled={disabled}
        aria-label={incrementLabel}
        title={incrementLabel}
      >
        <Plus aria-hidden />
      </Button>
    </div>
  );
}
