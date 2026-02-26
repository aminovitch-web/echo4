type ArenaLayoutProps = {
  children: React.ReactNode;
};

export default function ArenaLayout({ children }: ArenaLayoutProps) {
  return <div className="min-h-[100dvh]">{children}</div>;
}
