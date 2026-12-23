import React, { useRef, useState } from "react";
import geo from "@/lib/atlas/atlas-geo.json";
import { invert, project, PLATE_H, PLATE_W } from "@/lib/atlas/projection";
import { COUNTY_GEO, countyAt, countyBBox } from "@/lib/atlas/model";
import { formatCoords, parseCoords, type PlaceDateDraft } from "@/lib/atlas/place-date";
import { countyName } from "@/lib/story-facts";
import { PLACE_DATE_LIMITS as L } from "@/lib/data/save-story";
import { Field, FormBlock } from "./Field";
import type { StoryEditor } from "./use-story-editor";

/**
 * Click-to-pin map of Romania. Zooms to the story's county when it has one,
 * so a pin can be put on a street rather than a region; clicking inside
 * another county moves the story's county with it. Mouse-only by nature —
 * the coordinates field beside it is the keyboard route to the same value.
 */
const PinPicker: React.FC<{
  coords: { lat: number; lng: number } | null;
  county: string;
  onPick: (lat: number, lng: number) => void;
  language: "en" | "ro";
}> = ({ coords, county, onPick, language }) => {
  const en = language === "en";
  const svgRef = useRef<SVGSVGElement>(null);
  const [wholeCountry, setWholeCountry] = useState(false);
  const box = county && !wholeCountry ? countyBBox(county) : null;
  const pad = box ? Math.max(box[2] - box[0], box[3] - box[1]) * 0.12 : 0;
  const vb = box
    ? [box[0] - pad, box[1] - pad, box[2] - box[0] + 2 * pad, box[3] - box[1] + 2 * pad]
    : [0, 0, PLATE_W, PLATE_H];
  const unit = vb[2] / 100; // pin and stroke sizes track the zoom
  const pin = coords ? project(coords.lng, coords.lat) : null;

  const onClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return;
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    const [lng, lat] = invert(pt.x, pt.y);
    onPick(lat, lng);
  };

  return (
    <div className="ed-stack">
      <svg
        ref={svgRef}
        viewBox={vb.join(" ")}
        role="img"
        aria-label={en ? "Map of Romania: click to place the story's pin" : "Harta României: apasă pentru a fixa reperul poveștii"}
        onClick={onClick}
        className="ed-pin-map"
      >
        <path d={geo.nation} fill="rgba(var(--line-rgb), 0.07)" />
        {COUNTY_GEO.map((c) => (
          <path
            key={c.name}
            d={c.d}
            fill={c.name === county ? "rgba(var(--line-rgb), 0.22)" : "transparent"}
            stroke="rgba(var(--line-rgb), 0.45)"
            strokeWidth={unit * 0.12}
            strokeLinejoin="round"
          />
        ))}
        <path d={geo.nation} fill="none" stroke="var(--gold)" strokeWidth={unit * 0.25} strokeLinejoin="round" pointerEvents="none" />
        {pin && (
          <g transform={`translate(${pin[0]} ${pin[1]})`} pointerEvents="none">
            <circle r={unit * 2.2} fill="var(--ink-2)" stroke="var(--gold)" strokeWidth={unit * 0.45} />
            <circle r={unit * 0.9} fill="var(--gold)" />
          </g>
        )}
      </svg>
      {county && (
        <button type="button" onClick={() => setWholeCountry((w) => !w)} className="rs-link-quiet">
          {wholeCountry
            ? (en ? `Zoom to ${countyName(county, "en")}` : `Apropie ${county}`)
            : (en ? "Show all of Romania" : "Arată toată România")}
        </button>
      )}
    </div>
  );
};

/** Where and when a story happens: the fields that put it on the Atlas. */
export const PlaceTimeFields: React.FC<{ editor: StoryEditor<object> }> = ({ editor: { form, set, errorFor, language } }) => {
  const en = language === "en";
  const { placeDate: value, location: county } = form;
  const change = (patch: Partial<PlaceDateDraft>) => set((f) => ({ placeDate: { ...f.placeDate, ...patch } }));
  const parsed = parseCoords(value.coords);
  const coords = parsed && parsed !== "invalid" ? parsed : null;
  // The pin decides the county, however it was placed: a story pinned in
  // București but filed under Prahova would be listed in the wrong county.
  const followPin = (lat: number, lng: number) => {
    const at = countyAt(...project(lng, lat));
    if (at) set({ location: at });
  };

  return (
    <FormBlock title={en ? "Place & time" : "Loc și timp"}>
      <p className="ed-help">
        {en
          ? "Where and when the story happens. This is what places it on the Atlas and its timeline. All optional: without a pin the story sits in its county; without years it stays off the timeline."
          : "Unde și când se petrece povestea. Asta o așază pe Atlas și pe cronologie. Totul e opțional: fără reper, povestea stă în județul ei; fără ani, rămâne în afara cronologiei."}
      </p>

      <div className="ed-pin">
        <PinPicker
          coords={coords}
          county={county}
          language={language}
          onPick={(lat, lng) => {
            change({ coords: formatCoords(lat, lng) });
            followPin(lat, lng);
          }}
        />
        <div className="ed-stack">
          <Field
            label={en ? "Coordinates (latitude, longitude)" : "Coordonate (latitudine, longitudine)"}
            name="coords"
            error={errorFor("coords")}
            hint={en ? "Click the map, or paste from any map app." : "Apasă pe hartă sau lipește din orice aplicație de hărți."}
          >
            {/* No number pad: it has no comma, space or minus. */}
            <input
              type="text"
              value={value.coords}
              onChange={(e) => change({ coords: e.target.value })}
              // On blur rather than per keystroke, so a half-typed pair
              // doesn't flick the county around.
              onBlur={() => { if (coords) followPin(coords.lat, coords.lng); }}
              placeholder="44.4355, 26.1018"
              autoComplete="off"
              spellCheck={false}
            />
          </Field>
          {value.coords && (
            <button type="button" onClick={() => change({ coords: "" })} className="ed-small">
              {en ? "Remove pin" : "Elimină reperul"}
            </button>
          )}
        </div>
      </div>

      <div className="ed-pair">
        <Field label={en ? "Place name (English)" : "Numele locului (engleză)"}>
          <input type="text" lang="en" value={value.placeNameEn} onChange={(e) => change({ placeNameEn: e.target.value })} maxLength={L.PLACE_NAME_MAX} placeholder={en ? "e.g. University Square, Bucharest" : "ex. University Square, Bucharest"} />
        </Field>
        <Field label={en ? "Place name (Romanian)" : "Numele locului (română)"}>
          <input type="text" lang="ro" value={value.placeNameRo} onChange={(e) => change({ placeNameRo: e.target.value })} maxLength={L.PLACE_NAME_MAX} placeholder={en ? "e.g. Piața Universității, București" : "ex. Piața Universității, București"} />
        </Field>
      </div>

      <label className="ed-check">
        <input type="checkbox" className="rs-check" checked={value.timeless} onChange={(e) => change({ timeless: e.target.checked })} />
        <span>
          <span className="ed-check-title">{en ? "Timeless" : "Atemporală"}</span>
          <span className="ed-hint">{en ? "A legend, custom or landscape with no date of its own." : "O legendă, un obicei sau un peisaj fără o dată anume."}</span>
        </span>
      </label>

      {!value.timeless && (
        <>
          <div className="ed-pair is-years">
            <Field label={en ? "From year" : "Din anul"} name="yearStart" error={errorFor("yearStart")}>
              <input type="text" value={value.yearStart} onChange={(e) => change({ yearStart: e.target.value })} placeholder="1873" autoComplete="off" />
            </Field>
            <Field label={en ? "To year (optional)" : "Până în anul (opțional)"} name="yearEnd" error={errorFor("yearEnd")}>
              <input type="text" value={value.yearEnd} onChange={(e) => change({ yearEnd: e.target.value })} placeholder="1914" autoComplete="off" />
            </Field>
          </div>
          <div className="ed-pair">
            <Field label={en ? "Period label (English, optional)" : "Eticheta perioadei (engleză, opțional)"}>
              <input type="text" lang="en" value={value.eraLabelEn} onChange={(e) => change({ eraLabelEn: e.target.value })} maxLength={L.ERA_LABEL_MAX} placeholder={en ? "e.g. 15th century" : "ex. 15th century"} />
            </Field>
            <Field label={en ? "Period label (Romanian, optional)" : "Eticheta perioadei (română, opțional)"}>
              <input type="text" lang="ro" value={value.eraLabelRo} onChange={(e) => change({ eraLabelRo: e.target.value })} maxLength={L.ERA_LABEL_MAX} placeholder={en ? "e.g. secolul al XV-lea" : "ex. secolul al XV-lea"} />
            </Field>
          </div>
          <p className="ed-hint">
            {en
              ? "The label is shown instead of the years when they would overstate precision. Use a minus sign for BC (-82)."
              : "Eticheta apare în locul anilor când aceștia ar sugera o precizie falsă. Folosește minus pentru î.Hr. (-82)."}
          </p>
        </>
      )}
    </FormBlock>
  );
};
