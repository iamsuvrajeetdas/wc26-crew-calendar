import type { Metadata } from "next";
import "./globals.css";

// OG card is the true first screen (Design F1) — friends meet this in the group chat.
export const metadata: Metadata = {
  title: "Your World Cup, in your calendar",
  description: "Kickoff reminders for the matches you pick — know which game is when, plan your day around it. Lineups an hour before, live scores in your calendar.",
  openGraph: {
    title: "Your World Cup, in your calendar",
    description: "Kickoff reminders for your matches. Lineups an hour before, live scores in the event title.",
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
