import { describe, expect, it } from "vitest";

import { isRecognizedBiographyShape } from "@/lib/biography/normalize-upload";
import {
  getBiographyValidationErrorItems,
  prepareBiographyFromUpload,
} from "@/lib/biography/validate";
import { parseDateForSort } from "@/lib/formatting/dates";

const masterBiography = {
  $schema: "http://json-schema.org/draft-07/schema#",
  basics: {
    name: "Stijn Example",
    label: "Software Engineer",
    summary: "Builds software.",
    location: {
      region: "Utrecht",
      country: "Netherlands",
      country_code: "NL",
    },
    profiles: [{ network: "GitHub", url: "https://github.com/example" }],
  },
  work: [
    {
      organization: "ExampleCorp",
      location: "Utrecht",
      urls: ["https://examplecorp.example"],
      start_date: null,
      end_date: null,
      context: ["Fintech scale-up with 40 engineers"],
      highlights: ["Led the migration to TypeScript"],
      positions: [
        {
          title: "Intern",
          start_date: null,
          end_date: null,
          highlights: ["Built the onboarding dashboard"],
        },
        {
          title: "Software Engineer",
          position: "Engineer II",
          start_date: null,
          end_date: "present",
          highlights: ["Cut build times by 40%"],
        },
      ],
      tools: ["Git"],
      skills: ["TypeScript"],
      contacts: [{ name: "Jane Manager", title: "Manager", relation: "Boss" }],
    },
    {
      title: "Freelance Developer",
      organization: "Independent",
      start_date: null,
      end_date: null,
    },
  ],
  education: [
    {
      title: "BSc Computer Science",
      organization: "Example University",
      area: "Computer Science",
      degree: "BSc",
      location: "Utrecht",
      start_date: null,
      end_date: null,
      grade: 8,
      grade_scale: 10,
      courses: [],
    },
  ],
  volunteer: [
    {
      title: "Coach",
      organization: "Example Club",
      start_date: null,
      end_date: null,
      highlights: ["Mentored 15 kids"],
    },
  ],
  experience: [
    {
      title: "Board Member",
      organization: "Example Association",
      start_date: null,
      end_date: null,
      locations: ["Utrecht", "Amsterdam"],
    },
  ],
  competitions: [
    {
      title: "Example CTF",
      organization: "Example Org",
      type: "CTF",
      start_date: null,
      end_date: null,
      place: 3,
      team_size: 4,
      highlights: ["Solved 12 challenges"],
    },
  ],
  networking: [
    {
      title: "Example Conference",
      organization: "Example Org",
      type: "Networking Event",
      start_date: null,
      end_date: null,
    },
  ],
  research: [
    {
      title: "Example Topic",
      organization: "Example Lab",
      start_date: null,
      end_date: null,
      highlights: ["Published findings"],
    },
  ],
  projects: [
    {
      title: "Example Project",
      type: "Project",
      roles: ["Developer"],
      start_date: null,
      end_date: null,
      highlights: ["10k users"],
    },
  ],
  awards: [{ title: "Winner", date: null, awarder: "Example Hackathon" }],
  certificates: [
    {
      name: "First Aid",
      date: null,
      issuer: "Red Cross",
      urls: ["https://certificates.example/first-aid"],
    },
  ],
  languages: [{ language: "Dutch", fluency: "native" }],
  sports: [{ title: "Running" }],
  interests: ["Chess", "Go"],
};

const legacyBiography = {
  basics: {
    name: "Stijn Example",
    email: "stijn@example.com",
    phone: "",
    image: "",
    location: {
      city: "",
      region: "Utrecht",
      country: "Netherlands",
      country_code: "NL",
    },
    profiles: [
      { network: "GitHub", username: "example", url: "https://github.com/example" },
    ],
  },
  label: "Software Engineer",
  summary: "Builds software.",
  work: [
    {
      organization: "LegacyCorp",
      position: "Developer",
      start_date: "2020-01",
      end_date: "2022-06",
      highlights: ["Shipped a thing"],
    },
  ],
  skills: [{ name: "JavaScript" }],
};

describe("master resume schema biography parsing", () => {
  it("recognizes the master resume schema shape natively", () => {
    expect(isRecognizedBiographyShape(masterBiography)).toBe(true);
  });

  it("parses master-schema uploads without AI conversion", () => {
    const prepared = prepareBiographyFromUpload(masterBiography);
    expect(prepared).not.toBeNull();
    expect(prepared?.schemaValid).toBe(true);
  });

  it("hoists label and summary from basics", () => {
    const prepared = prepareBiographyFromUpload(masterBiography);
    expect(prepared?.biography.label).toBe("Software Engineer");
    expect(prepared?.biography.summary).toBe("Builds software.");
  });

  it("parses every experience bucket", () => {
    const prepared = prepareBiographyFromUpload(masterBiography);
    const types = new Map<string, number>();
    for (const item of prepared?.biography.experiences ?? []) {
      types.set(item.type, (types.get(item.type) ?? 0) + 1);
    }
    expect(types.get("work")).toBe(3);
    expect(types.get("education")).toBe(1);
    expect(types.get("volunteer")).toBe(1);
    expect(types.get("experience")).toBe(1);
    expect(types.get("competitions")).toBe(1);
    expect(types.get("networking")).toBe(1);
    expect(types.get("research")).toBe(1);
    expect(types.get("projects")).toBe(1);
  });

  it("keeps end_date 'present' and tolerates nulled dates", () => {
    const prepared = prepareBiographyFromUpload(masterBiography);
    const experiences = prepared?.biography.experiences ?? [];

    const freelance = experiences.find(
      (item) => item.title === "Freelance Developer",
    );
    expect(freelance?.start_date).toBe("");
    expect(freelance?.end_date ?? null).toBeNull();

    const education = experiences.find((item) => item.type === "education");
    expect(education?.start_date).toBe("");
    expect(education?.end_date ?? null).toBeNull();

    const ongoing = experiences.find(
      (item) => item.title === "Software Engineer",
    );
    expect(ongoing?.end_date).toBe("present");
  });

  it("flattens nested work positions with their own dates", () => {
    const prepared = prepareBiographyFromUpload(masterBiography);
    const positions =
      prepared?.biography.experiences.filter(
        (item) => item.type === "work" && item.title !== "Freelance Developer",
      ) ?? [];

    expect(positions).toHaveLength(2);
    expect(positions[0]?.title).toBe("Intern");
    expect(positions[0]?.organization).toBe("ExampleCorp");
    expect(positions[0]?.url).toBe("https://examplecorp.example");
    expect(positions[0]?.skills).toEqual(["TypeScript"]);
    expect(positions[0]?.highlights).toEqual([
      "Built the onboarding dashboard",
      "Led the migration to TypeScript",
    ]);
    expect(positions[1]?.title).toBe("Software Engineer");
    expect(positions[1]?.position).toBe("Engineer II");
    expect(positions[1]?.end_date).toBe("present");
  });

  it("parses attributes from master-schema buckets", () => {
    const prepared = prepareBiographyFromUpload(masterBiography);
    const attributes = prepared?.biography.attributes ?? [];

    const byType = new Map<string, unknown[]>();
    for (const item of attributes) {
      byType.set(item.type, [...(byType.get(item.type) ?? []), item]);
    }

    const languages = (byType.get("languages") ?? []) as {
      language?: string;
      fluency?: string;
    }[];
    expect(languages).toHaveLength(1);
    expect(languages[0]?.language).toBe("Dutch");
    expect(languages[0]?.fluency).toBe("native");

    const sports = (byType.get("sports") ?? []) as { name?: string }[];
    expect(sports).toHaveLength(1);
    expect(sports[0]?.name).toBe("Running");

    const certificates = (byType.get("certificates") ?? []) as {
      name?: string;
      issuer?: string;
      url?: string | null;
    }[];
    expect(certificates).toHaveLength(1);
    expect(certificates[0]?.name).toBe("First Aid");
    expect(certificates[0]?.issuer).toBe("Red Cross");
    expect(certificates[0]?.url).toBe("https://certificates.example/first-aid");

    const awards = (byType.get("awards") ?? []) as { title?: string }[];
    expect(awards).toHaveLength(1);
    expect(awards[0]?.title).toBe("Winner");

    const interests = (byType.get("interests") ?? []) as { value?: string }[];
    expect(interests.map((item) => item.value)).toEqual(["Chess", "Go"]);
  });

  it("reports no format errors for a schema-valid file with nulled dates", () => {
    expect(getBiographyValidationErrorItems(masterBiography)).toBeNull();
  });

  it("still parses the legacy flat shape", () => {
    const prepared = prepareBiographyFromUpload(legacyBiography);
    expect(prepared).not.toBeNull();
    expect(prepared?.biography.experiences).toHaveLength(1);
    expect(prepared?.biography.experiences[0]?.start_date).toBe("2020-01");
  });
});

describe("parseDateForSort", () => {
  it("treats 'present' as now", () => {
    const before = Date.now() - 1_000;
    const value = parseDateForSort("present");
    const after = Date.now() + 1_000;
    expect(value).toBeGreaterThanOrEqual(before);
    expect(value).toBeLessThanOrEqual(after);
  });
});
