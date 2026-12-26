import Workspace from "@/components/Workspace";
import { storageEnabled } from "@/lib/storage/config";

export default function Home() {
  return <Workspace photosEnabled={storageEnabled()} />;
}
