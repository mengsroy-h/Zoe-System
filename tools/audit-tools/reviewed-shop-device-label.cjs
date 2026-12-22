'use strict';
// A770 ៖ ការកែតែមួយដែលបានត្រួតលើតារាង public.member_devices ៖ ជួរឈរ label (text not null) នៅចុងក្រោយ
// (migration 20261221210000_zoe_shop_device_labels.sql)។ ទម្រង់ផ្សេងពីនេះ ➜ បោះកំហុស (អ្នកយាម schema នៅក្រហម)។
const { isDeepStrictEqual } = require('node:util');
const LABEL_COLUMN = ['label', 'text', true];
const isDeviceTable = row => row && row.schema === 'public' && row.name === 'member_devices' && row.kind === 'r';
function projectReviewedDeviceLabel(catalog) {
    const tables = catalog.relations.filter(isDeviceTable);
    if (tables.length !== 1) throw new Error('Reviewed member_devices table missing or duplicated');
    const columns = tables[0].columns;
    if (!Array.isArray(columns) || !isDeepStrictEqual(columns[columns.length - 1], LABEL_COLUMN)
        || columns.filter(column => Array.isArray(column) && column[0] === 'label').length !== 1)
        throw new Error('Reviewed member_devices.label column changed');
    return { ...catalog, relations: catalog.relations.map(row => isDeviceTable(row) ? { ...row, columns: columns.slice(0, -1) } : row) };
}
module.exports = { projectReviewedDeviceLabel };
