# Green slopes

These scripts made the files in `slopes/`: how each mapped green in the US falls. Copy them to an empty working folder and run them there in order. The full country takes a couple of hours on four cores.

    pip install numpy shapely pyarrow laspy lazrs requests pillow
    curl -o resources.geojson https://raw.githubusercontent.com/hobuinc/usgs-lidar/master/boundaries/resources.geojson
    mkdir -p out
    python3 map.py          # mapped greens and courses, from Overture Maps
    python3 plan.py         # which USGS surveys cover each green
    python3 run.py          # slopes from the newest sound survey; stop and restart freely
    python3 feet.py         # which surveys store heights in feet...
    python3 scale.py        # ...and a closer look at the unclear ones
    python3 two.py          # optional: how far two surveys of the same greens differ
    python3 pack.py slopes  # the files the app reads

Left out on purpose: surveys flown before 2011 or undated, greens with too few points, and greens or whole courses whose outline doesn't fit the ground in the survey, which usually means a rebuild.

Slopes: USGS 3D Elevation Program, public domain. Outlines: (c) OpenStreetMap contributors, ODbL, by way of Overture Maps.
