-- REQ-PRE-03 (Slice 3a): Agrega 'precio_fijo' al enum tipo_valor_regla en su propia migración.

-- DOWN:
-- NOTE: alter type tipo_valor_regla add value no es reversible en PostgreSQL.

alter type tipo_valor_regla add value 'precio_fijo';
