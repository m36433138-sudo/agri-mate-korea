import { PageHeader } from "@/components/page/PageParts";
import { BladeSharpeningPanel } from "@/components/blades/BladeSharpeningPanel";

export default function BladeSharpening() {
  return (
    <div className="max-w-4xl">
      <PageHeader title="예취 칼날 연마" className="mb-4" />
      <BladeSharpeningPanel />
    </div>
  );
}
