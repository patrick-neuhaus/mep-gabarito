from app.gemini_premark import map_gemini_detections_to_items


def test_gemini_mapping_uses_duct_bbox_not_tag_bbox():
    items = map_gemini_detections_to_items(
        [
            {
                "text": "I-70x20",
                "tag_bbox_2d": [10, 20, 30, 40],
                "duct_bbox_2d": [100, 200, 300, 400],
                "duct_type": "rectangular",
                "color": "blue",
                "pathPoints": [[200, 100], [400, 100]],
                "angle_deg": None,
                "touches_tile_edge": False,
            }
        ]
    )

    assert len(items) == 1
    assert items[0]["bbox_2d"] == [100.0, 200.0, 300.0, 400.0]
    assert items[0]["bbox_2d"] != [10.0, 20.0, 30.0, 40.0]
    assert items[0]["status"] == "ia"
    assert items[0]["type"] == "rectangular"
    assert items[0]["cor"] == "blue"


def test_gemini_mapping_discards_item_without_valid_duct_bbox():
    items = map_gemini_detections_to_items(
        [
            {
                "text": "R-55x25",
                "tag_bbox_2d": [10, 20, 30, 40],
                "duct_bbox_2d": [100, 200, 300],
                "duct_type": "rectangular",
                "color": "orange",
            }
        ]
    )

    assert items == []
