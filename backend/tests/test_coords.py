from app.coords import norm_to_px, parse_items, px_to_norm

W = 1900
H = 839
TOLERANCE = 0.6

GOLDEN_CASES = [
    ("I-25x25", [388, 252, 417, 301], (478.8, 325.5, 571.9, 349.9)),
    ("o15", [320, 161, 388, 175], (305.9, 268.5, 332.5, 325.5)),
]


def assert_close_tuple(actual, expected, tolerance):
    assert len(actual) == len(expected)
    for actual_value, expected_value in zip(actual, expected):
        assert actual_value == expected_value or abs(actual_value - expected_value) <= tolerance


def assert_close_list(actual, expected, tolerance):
    assert len(actual) == len(expected)
    for actual_value, expected_value in zip(actual, expected):
        assert actual_value == expected_value or abs(actual_value - expected_value) <= tolerance


def test_norm_to_px_matches_golden_cases():
    for _, bbox, expected_px in GOLDEN_CASES:
        assert_close_tuple(norm_to_px(bbox, W, H), expected_px, TOLERANCE)


def test_round_trip_matches_norm_within_tolerance():
    for _, bbox, _ in GOLDEN_CASES:
        x0, y0, x1, y1 = norm_to_px(bbox, W, H)
        assert_close_list(px_to_norm(x0, y0, x1, y1, W, H), bbox, 0.5)


def test_parse_items_accepts_result_with_and_without_cor():
    data = {
        "result": [
            {"text": "I-25x25", "bbox_2d": [388, 252, 417, 301], "cor": "blue"},
            {"text": "o15", "box_2d": [320, 161, 388, 175]},
        ]
    }

    items, ignored = parse_items(data)

    assert ignored == []
    assert len(items) == 2
    assert items[0]["text"] == "I-25x25"
    assert items[0]["cor"] == "blue"
    assert items[0]["bbox_2d"] == [388.0, 252.0, 417.0, 301.0]
    assert items[0]["type"] == "rectangular"
    assert items[0]["categoria"] is None
    assert items[0]["ambiguous"] is False
    assert items[0]["status"] == "ia"
    assert items[0]["id"]
    assert items[1]["text"] == "o15"
    assert items[1]["cor"] is None
    assert items[1]["bbox_2d"] == [320.0, 161.0, 388.0, 175.0]


def test_parse_items_rejects_out_of_range_bbox():
    data = {
        "result": [
            {"text": "bad", "bbox_2d": [0, 10, 1001, 20]},
            {"text": "ok", "bbox_2d": [0, 10, 100, 20]},
        ]
    }

    items, ignored = parse_items(data)

    assert len(items) == 1
    assert items[0]["text"] == "ok"
    assert len(ignored) == 1
    assert ignored[0]["index"] == 0
    assert ignored[0]["reason"] == "bbox_out_of_range"
