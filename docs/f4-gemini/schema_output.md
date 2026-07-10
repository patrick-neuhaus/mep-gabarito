```json
{
  "type": "ARRAY",
  "items": {
    "type": "OBJECT",
    "required": [
      "text",
      "tag_bbox_2d",
      "duct_bbox_2d",
      "duct_type",
      "color"
    ],
    "properties": {
      "text": {
        "type": "STRING"
      },
      "color": {
        "type": "STRING"
      },
      "angle_deg": {
        "type": "NUMBER",
        "nullable": true,
        "description": "Ângulo do duto se diagonal (0-90); omitir para ortogonais"
      },
      "duct_type": {
        "type": "STRING"
      },
      "pathPoints": {
        "type": "ARRAY",
        "items": {
          "type": "ARRAY",
          "items": {
            "type": "NUMBER"
          }
        },
        "nullable": true,
        "description": "Linha de centro do duto circular: sequência de pontos [x,y] normalizados 0-1000"
      },
      "tag_bbox_2d": {
        "type": "ARRAY",
        "items": {
          "type": "NUMBER"
        }
      },
      "duct_bbox_2d": {
        "type": "ARRAY",
        "items": {
          "type": "NUMBER"
        }
      },
      "touches_tile_edge": {
        "type": "BOOLEAN",
        "nullable": true,
        "description": "true se o contorno do duto toca alguma borda do tile (top/right/bottom/left)"
      }
    }
  }
}
```
