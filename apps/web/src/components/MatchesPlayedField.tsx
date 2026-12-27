import { CounterField, type CounterFieldProps } from "@/components/CounterField";
import { useLocale } from "@/contexts/LocaleContext";

export function MatchesPlayedField(props: CounterFieldProps) {
  const { t } = useLocale();
  return (
    <CounterField
      {...props}
      label={t("itemReviewForm.matchesPlayed")}
      incrementLabel={t("itemReviewForm.addOneMatch")}
    />
  );
}
