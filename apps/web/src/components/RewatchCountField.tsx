import { CounterField, type CounterFieldProps } from "@/components/CounterField";
import { useLocale } from "@/contexts/LocaleContext";

export function RewatchCountField(props: CounterFieldProps) {
  const { t } = useLocale();
  return (
    <CounterField
      {...props}
      label={t("itemReviewForm.rewatchCount")}
      incrementLabel={t("itemReviewForm.addOneRewatch")}
    />
  );
}
