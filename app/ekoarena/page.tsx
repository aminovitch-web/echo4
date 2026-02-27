import ArenaModeShell from "@/components/arena/arena-mode-shell";
import EkoArenaDemoMode, { type EkoArenaDemoView } from "@/components/arena/ekoarena-demo-mode";

export const dynamic = "force-dynamic";

type EkoArenaPageProps = {
  searchParams?: Promise<{
    demo?: string;
    view?: string;
  }>;
};

const toDemoView = (value: string | undefined): EkoArenaDemoView => {
  if (value === "flag" || value === "leaderboard" || value === "review") {
    return value;
  }
  return "quiz";
};

export default async function EkoArenaPage({ searchParams }: EkoArenaPageProps) {
  const resolvedSearchParams = searchParams ? await searchParams : undefined;

  if (resolvedSearchParams?.demo === "true") {
    return <EkoArenaDemoMode view={toDemoView(resolvedSearchParams.view)} />;
  }

  return <ArenaModeShell />;
}
