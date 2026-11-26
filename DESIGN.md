---
name: umbrella-system
description: Tactile paper-metaphor clinical medical record workspace
colors:
  frame: "#D2DBD9"
  canvas: "#E3E9E7"
  surface: "#EEF2F1"
  surfaceRaised: "#F6F8F7"
  white: "#FCFEFD"
  textPrimary: "#182426"
  inkSecondary: "#38484A"
  inkMuted: "#546466"
  inkSoft: "#738284"
  primary: "#0F6B6E"
  primaryHover: "#0B5658"
  primarySoft: "#DCEEEF"
  primaryBorder: "#9CC7C9"
  onPrimary: "#FCFEFD"
  accent: "#CFE8E5"
  accentNeon: "#E6FF33"
  recordVisit: "#D96B6B"
  statusSuccess: "#177A56"
  statusWarning: "#9F5808"
  statusCritical: "#C43838"
  statusInfo: "#1C649C"
  tabSlate1: "#3E5052"
  tabSlate2: "#485C5E"
  tabSlate3: "#526769"
  tabSlate4: "#5D7375"
  surfaceSubtle: "#F2F5F4"
  surfaceMuted: "#F8FAFA"
  borderHairline: "#C2CDCB"
  borderGrid: "#DCE3E1"
  axisLine: "#5E6D6F"
typography:
  display:
    fontFamily: "Inter, -apple-system, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "Inter, -apple-system, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Inter, -apple-system, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "normal"
  label:
    fontFamily: "Inter, -apple-system, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "0.02em"
rounded:
  sm: "8px"
  md: "12px"
  lg: "16px"
  card: "24px"
  tile: "32px"
  frame: "42px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  2xl: "32px"
  3xl: "48px"
---

## Overview

The Umbrella System visual design embodies an authentic, physical clinical folder metaphor. Designed for clinicians navigating high-density patient data under cognitive pressure, the system emphasizes spatial tactility, descending stepladder organization, and clear division of clinical signals. Notched card corners, hairlines, and muted stone/slate surfaces replace generic digital card tropes, ensuring that high-priority clinical warnings and vital signs stand out with authoritative precision.

## Colors

The palette uses a **Clinical Spruce & Mineral Paper** system built in OKLCH with WCAG AA contrast across all clinical surfaces:
- **Surface & Canvas**: `frame` (`#D2DBD9`), `canvas` (`#E3E9E7`), `surface` (`#EEF2F1`), `surfaceRaised` (`#F6F8F7`), and `white` (`#FCFEFD`) provide crisp mineral-tinted layering without blinding starkness.
- **Ink & Contrast**: `textPrimary` (`#182426`, >14:1 contrast) and `inkMuted` (`#546466`, ≥5.4:1 contrast on surface) ensure strict legibility for clinical notes, telemetry, and timestamps.
- **Brand Primary & Accents**: `primary` (`#0F6B6E`) with `onPrimary` (`#FCFEFD`) anchors primary actions and active states; `primarySoft` (`#DCEEEF`) and `accent` (`#CFE8E5`) provide low-chroma highlights; `accentNeon` (`#E6FF33`) is reserved for active timeline milestone nodes and selection highlights.
- **Stepladder Slate**: `tabSlate1` (`#3E5052`) through `tabSlate4` (`#5D7375`) structure physical depth while maintaining ≥4.9:1 contrast with white tab labels.
- **Clinical Status**: Semantic triads (`solid`, `soft`, `border`, `ink`) for `statusSuccess` (`#177A56`), `statusWarning` (`#9F5808`), `statusCritical` (`#C43838`), and `statusInfo` (`#1C649C`), plus category tokens (`recordVisit`, `recordMedication`, `recordLab`, `recordImaging`, `recordAllergy`, `recordGenetics`) for timeline and folder wayfinding.

## Typography

The type system prioritizes immediate scannability across clinical encounters:
- **Font Families**: Inter for Latin characters; IBM Plex Sans Arabic for Arabic RTL scripts.
- **Scale**: Display (28px bold, -0.02em tracking) for primary patient workspace identifiers; Headline (20px semi-bold) for card titles; Body (14px regular) for clinical notes and diagnoses; Label (12px bold) for telemetry units, badges, and timestamps.
- **Numerics**: Tabular figures used for vital sign metrics and timeline dates to prevent optical jitter.

## Elevation

Rather than soft drop shadows and floating cards, the elevation system is grounded in physical paper layering:
- **Hairlines**: 1px borders (`borderHairline: #D1D3CB`, `borderGrid: #EAECE4`) define cards and dividers.
- **Subtle Contact Inset**: 1px crisp borders establish layering without diffuse blur.
- **Notched Cutouts**: Angled corners (e.g. 10px cutouts) mimic physical folder tabs and clinical index cards.

## Components

- **Stepladder Tabs**: Descending diagonal tabs providing rapid visual and spatial affordances across clinical domains (`Overview` through `Genetics`).
- **Clinical Diagnosis Card**: Prominently displays primary diagnosis, ICD-10 code, clinical notes, and active care pathway with clear attending clinician attribution.
- **Vital Signs Panel**: High-visibility metric cards (heart rate, blood pressure, oxygen saturation, glucose) with unit labels and measurement timestamps.
- **Continuous Care Timeline**: Horizontal time axis projecting clinical milestones, medication events, and lab findings chronologically with zoom level support.
- **Filter Toolbar**: Quick toggles directly above the timeline for granular filtering across visit types and clinical modalities.

## Do's and Don'ts

### Do's
- **Do** always use semantic tokens (`var(--color-...)`, `var(--radius-...)`) generated from `docs/design/tokens.json`.
- **Do** ensure critical allergy and safety chips are prominently positioned with high contrast.
- **Do** maintain bilingual alignment and proper directional layout for both LTR and RTL.
- **Do** anchor metrics with explicit time and attribution ("recorded by / when").

### Don'ts
- **Don't** use raw hex literals (`#hex`) anywhere in application code outside the generated token files.
- **Don't** add diffuse SaaS drop shadows or arbitrary gradient borders.
- **Don't** hide critical patient identity or vital signs behind multi-level navigation.
- **Don't** introduce blocklisted legacy terms or synthetic non-token styles.
