import type { Site } from "../../content/types";

export interface TourHotspot {
  id: string;
  label: string;
  title: string;
  body: string;
  position: [number, number, number];
  focus: { target: [number, number, number]; offset: [number, number, number]; anchor?: [number, number, number] };
}

export interface TourConfig {
  year: string;
  referenceEra: string;
  period: string;
  modelNote: string;
  description: string;
  camera: {
    desktop: [number, number, number];
    compact: [number, number, number];
    target: [number, number, number];
  };
  hotspots: TourHotspot[];
}

/** Location-specific interpretation details, grounded in the site's curated photographs and story. */
export function tourConfig(site: Site): TourConfig {
  switch (site.id) {
    case "thian-hock-keng":
      return {
        year: "c. 1842",
        referenceEra: "c1890",
        period: "The first decades of the temple",
        modelNote: "The three-hall layout and roof forms draw on historical records and surviving architecture. The precise c. 1842 shoreline, colors and ornament are approximate.",
        description: "A Hokkien temple to Mazu took shape here between 1839 and 1842. Fujian artisans and materials from China formed a three-hall compound with granite columns, ceramic roof decoration and sweeping swallowtail ridges. In this early period Telok Ayer still lay close to the shore; later land reclamation moved the coast away.",
        camera: { desktop: [3.5, 6.15, 18.5], compact: [3.5, 7.6, 24.8], target: [0, 1.72, 2.45] },
        hotspots: [
          { id: "swallowtail", label: "Swallowtail roofs", title: "Ridges that rise like wings", body: "The upturned ridge ends are characteristic of traditional Hokkien temple roofs. Ceramic fragments form decorative figures and animals along the ridges.", position: [-1.2, 4.78, 3.45], focus: { target: [-0.7, 4.35, 3.45], offset: [1, 2.15, 7.6] } },
          { id: "granite", label: "Granite columns", title: "A temple built by a community", body: "Granite pillars and carved stone details anchor the halls. Building materials were shipped from China, while Fujian artisans made the carvings. Tan Tock Seng's donation is recorded on a granite tablet inside.", position: [2.4, 2.2, 4.72], focus: { target: [2.05, 1.8, 4.55], offset: [2.1, 1.45, 6.8] } },
          { id: "shore", label: "Telok Ayer shore", title: "Before the coast moved", body: "This interpretation places the temple near the water that once bordered Telok Ayer. Reclamation from 1879 pushed the shoreline back, changing a seaside approach into today's urban street.", position: [-2.15, 0.9, 7.62], focus: { target: [-0.7, 1.15, 6.6], offset: [-2.9, 4.4, 11.6], anchor: [-2.1, 0.14, 8.02] } },
        ],
      };
    case "sri-mariamman-temple":
      return {
        year: "c. 1910",
        referenceEra: "c1910",
        period: "South Bridge Road before the 1925 tower rebuild",
        modelNote: "The c. 1910 photograph guides the three-tier profile and street wall. The colored reliefs, painted trim and details inside the compound are interpretive.",
        description: "Sri Mariamman began as a wood-and-attap shrine founded by Naraina Pillai by 1827. This c. 1910 interpretation shows the earlier three-tier entrance tower and walled compound before the five-tier gopuram replaced it in 1925. South Bridge Road and nearby Jamae Mosque form part of the historic streetscape.",
        camera: { desktop: [3.8, 5.55, 20.5], compact: [3.6, 7.45, 33.5], target: [1.8, 2.55, 2.35] },
        hotspots: [
          { id: "gopuram", label: "Three-tier gopuram", title: "The tower before 1925", body: "The earlier three-tier entrance tower had a more restrained design. The five-tier gopuram seen today replaced it in 1925.", position: [-1.3, 6.45, 4.12], focus: { target: [0, 4.68, 4.04], offset: [0.82, 1.3, 7.5], anchor: [-0.96, 5.45, 4.38] } },
          { id: "compound", label: "Temple compound", title: "A sacred precinct on the road", body: "The temple site was set aside in Singapore's first town plan in 1823. A low enclosure wall separates the temple grounds from South Bridge Road.", position: [-3.25, 1.46, 4.6], focus: { target: [-3.35, 1.3, 4.15], offset: [-1.9, 2.5, 8.8] } },
          { id: "minarets", label: "Neighbouring minarets", title: "A shared streetscape", body: "The paired towers at the right represent nearby Jamae Mosque, built between 1830 and 1835 by Chulia Muslims from India's Coromandel Coast. The two heritage sites stood in the same South Bridge Road view.", position: [8.2, 4.68, -0.95], focus: { target: [9.15, 4.05, -0.7], offset: [1.65, 1.8, 8.25] } },
        ],
      };
    default:
      return {
        year: "1932",
        referenceEra: "c1930",
        period: "The present Sultan Mosque is completed",
        modelNote: "The two domes, minarets, arched frontage and bottle bands draw on historical references. Small architectural details and street surroundings are approximate.",
        description: "Architect Denis Santry of Swan & Maclaren designed the larger mosque in an Indo-Saracenic style drawing on Indian, Islamic and European influences. Work began in 1928 and the mosque was completed in 1932. Its great golden onion domes, prayer hall and bottle-set bases express contributions from across the community.",
        camera: { desktop: [7.2, 9.1, 21.0], compact: [6.6, 10.2, 26.5], target: [0, 3.75, 0.5] },
        hotspots: [
          { id: "dome", label: "Golden onion dome", title: "A landmark above Kampong Glam", body: "The large golden onion dome is the mosque's most recognisable feature. The 1920s design by Denis Santry combined Indian, Islamic and European architectural influences.", position: [-0.65, 7.7, 2.35], focus: { target: [0, 7.05, 1.2], offset: [2.5, 2, 8.15] } },
          { id: "bottles", label: "Bottle-set base", title: "A contribution from many hands", body: "Dark glass bottles ring the base of the dome. They were donated by members of the community, including people with modest means, so everyone could contribute to the building.", position: [1.33, 5.7, 2.03], focus: { target: [0.72, 5.76, 2.11], offset: [2.15, 1.7, 6.6] } },
          { id: "prayerhall", label: "Prayer hall", title: "A gathering place", body: "The mosque's prayer hall was designed to hold up to 5,000 worshippers. Sultan Mosque remains an active place of worship; this 3D interpretation shows the exterior.", position: [0, 2.52, 4.35], focus: { target: [0, 2.4, 4.07], offset: [1.3, 1.55, 7.8] } },
        ],
      };
  }
}
