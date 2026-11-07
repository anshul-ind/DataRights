/** Temporary fixture data for landing preview cards (replace with API later). */
export type LandingDatasetFixture = {
  id: string;
  title: string;
  clips: number;
  tags: string[];
};

export const landingDatasetFixtures: LandingDatasetFixture[] = [
  {
    id: "fixture-kitchen",
    title: "Domestic tasks — kitchen",
    clips: 1280,
    tags: ["Indoor", "RGB", "Consent verified"],
  },
  {
    id: "fixture-mobility",
    title: "Mobility & transit",
    clips: 3420,
    tags: ["Outdoor", "Multi-angle"],
  },
  {
    id: "fixture-gestures",
    title: "Fine motor gestures",
    clips: 890,
    tags: ["Close-up", "Hands"],
  },
];
