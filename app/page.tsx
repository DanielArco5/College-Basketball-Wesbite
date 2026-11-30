import HomeView from "./HomeView";

export const metadata = {
  title: { absolute: "CBB · College basketball, ranked on hustle and efficiency" },
  description:
    "A 2026-27 Top 25 that blends our box-score formula with KenPom, " +
    "Torvik and ESPN, plus shot charts for every Division I team and player.",
};

export default function Home() {
  return <HomeView tab="overview" />;
}
