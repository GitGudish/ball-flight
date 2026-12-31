# Green slopes

These scripts made the files in `slopes/`. Run them in order from an empty working folder; each writes there for the next.

    pip install numpy shapely pyarrow laspy lazrs rasterio
    mkdir -p out hier
    python3 greens1_map.py       # mapped golf features, from Overture Maps
    python3 greens2_plan.py      # which USGS surveys cover each green
    python3 greens3_points.py    # slopes from the survey points
    python3 greens4_heights.py CA_SanDiegoCo_D24 all sd.dem   # a newer height map, where there is one
    python3 greens5_pack.py ../slopes

Each green uses its newest sound survey. Where an older one disagrees by more than 1% of slope the green is marked as probably rebuilt, and it is left out when the outline no longer looks like a green.

Slopes: USGS 3D Elevation Program, public domain. Outlines: (c) OpenStreetMap contributors, ODbL, by way of Overture Maps.
