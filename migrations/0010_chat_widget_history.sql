-- Widget parts first become server-owned with this release. Keep all other
-- historical parts in order, and clear the reserved part from pre-release rows.
UPDATE chat_messages AS message
SET parts = (
  SELECT json_group_array(CASE part.type WHEN 'object' THEN json(part.value) WHEN 'array' THEN json(part.value) ELSE part.value END)
  FROM (
    SELECT value, type
    FROM json_each(message.parts)
    WHERE coalesce(CASE WHEN type = 'object' THEN json_extract(value, '$.type') END, '') <> 'tool-present_financial_data'
    ORDER BY key
  ) AS part
)
WHERE EXISTS (
  SELECT 1 FROM json_each(CASE WHEN json_valid(message.parts) THEN message.parts ELSE '[]' END) AS part
  WHERE CASE WHEN part.type = 'object' THEN json_extract(part.value, '$.type') END = 'tool-present_financial_data'
);
