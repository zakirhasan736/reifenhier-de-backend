import test from 'node:test';
import assert from 'node:assert/strict';
import Click from '../src/models/click.js';
import AwinTransaction from '../src/models/awinTransaction.js';
import { conversionReport, sourceFromClickRef } from '../src/api/ops/conversion.js';

test('sourceFromClickRef reads the page/tool from rx clickrefs', () => {
    assert.equal(sourceFromClickRef('rx-65f0abc12345-produktseite'), 'produktseite');
    assert.equal(sourceFromClickRef('rx-1-searchlight'), 'searchlight');
    assert.equal(sourceFromClickRef(''), 'unknown');
    assert.equal(sourceFromClickRef('other'), 'unknown');
});

test('conversionReport merges clicks and sales per shop, source and country', async () => {
    const origAgg = Click.aggregate;
    const origFind = AwinTransaction.find;
    const origCount = Click.countDocuments;
    Click.countDocuments = async () => 3; // bot-burst clicks left out of the stats
    // Route each aggregate by the shape of its $group _id
    Click.aggregate = async pipeline => {
        const id = JSON.stringify(pipeline.find(s => s.$group)?.$group?._id ?? null);
        if (id === 'null') return [{ clicks: 120, visitors: 40, visitorProducts: 55 }];
        if (id.includes('$country')) return [{ _id: 'DE', clicks: 90 }, { _id: 'BD', clicks: 25 }, { _id: 'AT', clicks: 5 }];
        if (id.includes('$device_type')) return [{ _id: 'mobile', clicks: 80 }, { _id: 'desktop', clicks: 40 }];
        if (id.includes('$source')) return [{ _id: 'Produktseite', clicks: 70 }, { _id: 'searchlight', clicks: 50 }];
        return [
            { _id: '111', vendor: 'Reifentiefpreis DE', clicks: 60, awinLinks: 60 },
            { _id: '222', vendor: 'Shop B', clicks: 40, awinLinks: 40 },
            { _id: '333', vendor: 'Shop C', clicks: 20, awinLinks: 15 },
        ];
    };
    AwinTransaction.find = () => ({
        select: () => ({
            lean: async () => [
                { merchantId: '111', status: 'approved', commission: 4, clickRef: 'rx-abc-produktseite' },
                { merchantId: '111', status: 'pending', commission: 3, clickRef: 'rx-abc-searchlight' },
                { merchantId: '999', merchantName: 'Late Shop', status: 'pending', commission: 2, clickRef: '' },
            ],
        }),
    });
    let body;
    try {
        await conversionReport({ query: { days: '30' } }, { json: b => (body = b) });
    } finally {
        Click.aggregate = origAgg;
        AwinTransaction.find = origFind;
        Click.countDocuments = origCount;
    }
    assert.equal(body.clicks, 120);
    assert.equal(body.uniqueVisitors, 40);
    assert.equal(body.clicksPerVisitor, 3);
    assert.equal(body.dachClicks, 95);
    assert.equal(body.sales, 3);
    assert.equal(body.rateVsClicks, 2.5);
    assert.equal(body.rateVsVisitors, 7.5);
    assert.equal(body.suspectClicks, 3);
    const rtp = body.vendors.find(v => v.merchantId === '111');
    assert.equal(rtp.sales, 2);
    assert.equal(rtp.rate, 3.3);
    assert.equal(body.vendors.find(v => v.merchantId === '222').flag, 'no_sales');
    assert.equal(body.vendors.find(v => v.merchantId === '333').flag, 'untracked_links');
    assert.deepEqual(body.salesWithoutClicks, [{ merchantId: '999', vendor: 'Late Shop', sales: 1 }]);
    const prod = body.bySource.find(s => s.source === 'produktseite');
    assert.equal(prod.clicks, 70);
    assert.equal(prod.sales, 1);
});
