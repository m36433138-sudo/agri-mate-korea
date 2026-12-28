import { ClosePreviewDialog } from "@/components/accounting/MonthCloseBoard";
import { useCloseState } from "@/components/accounting/closeData";
import type { FlowPartProps, FlowParts } from "./index";

function CloseAction({ run, onDone, onClose }: FlowPartProps) {
  const { data: s } = useCloseState();
  if (!s) return null;
  const [y, m] = run.subject.split("-").map(Number);
  const through = `${run.subject}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
  return <ClosePreviewDialog s={s} through={through} onClose={onClose} onSaved={onDone} />;
}

export default { action: { close: CloseAction } } satisfies FlowParts;
