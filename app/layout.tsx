import type { Metadata } from "next";
import "./globals.css";

// OG card is the true first screen (Design F1) — friends meet this in the group chat.
export const metadata: Metadata = {
  title: "Your World Cup, in your calendar",
  description: "Pick matches, get kickoff alerts, lineups an hour before. From your crew.",
  openGraph: {
    title: "Your World Cup, in your calendar",
    description: "Pick your matches, get kickoff alerts, lineups an hour before kickoff.",
    images: ["/og.png"],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
