import { LabShell } from "@/components/lab/LabShell";
import { readTourMedia } from "@/lib/lab/tour-media.server";

export default function LabLayout({ children }: { children: React.ReactNode }) {
  return <LabShell tourMedia={readTourMedia()}>{children}</LabShell>;
}
