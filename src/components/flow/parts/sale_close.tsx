/** 기계 판매 마무리의 창: 기계 화면 「판매 마무리」와 같은 창을 쓴다 */
import { FilingStepDialog, FlawsDialog, FuelDialog, HandoverDialog, type SaleStepProps } from "@/components/machines/SaleClosingDialogs";
import type { FlowPartProps, FlowParts } from "./index";

const withSale = (Dialog: (p: SaleStepProps) => JSX.Element | null) => function SaleAction({ run, onDone, onClose }: FlowPartProps) {
  return <Dialog historyId={run.subject} onClose={onClose} onSaved={onDone} />;
};
export default { action: { flaws: withSale(FlawsDialog), handover: withSale(HandoverDialog), filing: withSale(FilingStepDialog), fuel: withSale(FuelDialog) } } satisfies FlowParts;
