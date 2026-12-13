import { plans, termsVersion } from './data.js'

const server = () => `${process.env.PUBLIC_API_URL || 'https://api.reifexa.de'}/api/fitment/v1`
const err = (description) => ({ description, content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } })
const q = (name, description, example, schema = { type: 'string' }) => ({ name, in: 'query', required: false, description, schema, example })

/** OpenAPI 3 description of the Reifexa Auto-API (public, served at /api/fitment/openapi.json). */
export function openApiSpec() {
  const planText = Object.entries(plans)
    .map(([id, p]) => `${p.name || id}: ${p.models ? `top ${p.models} models` : 'all models'}, ${p.daily} requests/day, ${p.ips} IP(s)${p.bySize ? ', size search' : ''}`)
    .join('; ')
  return {
    openapi: '3.0.3',
    info: {
      title: 'Reifexa Auto-API',
      version: '1.3.0',
      description:
        'Vehicle → tyre-size data for the German market: models with their generations, build years and factory tyre sizes per axle, ' +
        'and the reverse search "which models use 205/55 R16?". Every request needs a bearer key AND must come from a server IP address ' +
        `that Reifexa has approved for that key. Plans – ${planText}. ` +
        'Each vehicle has "verified": true when Reifexa has checked it; other records are AI-generated suggestions. Always check the ' +
        `vehicle papers (CoC) before fitting tyres. Terms version ${termsVersion}.`,
      contact: { name: 'Reifexa Auto-API', url: 'https://www.reifexa.de/auto-api' },
      termsOfService: 'https://www.reifexa.de/auto-api/bedingungen',
    },
    servers: [{ url: server() }],
    security: [{ BearerKey: [] }],
    paths: {
      '/vehicles': {
        get: {
          summary: 'Vehicles with tyre sizes (filter by make, model, year, size)',
          operationId: 'listVehicles',
          parameters: [
            q('make', 'Make, e.g. VW, BMW, Mercedes', 'VW'),
            q('model', 'Model family (requires make). "Golf 7" also finds Golf', 'Golf'),
            q('year', 'Build year – only generations built in that year', '2018'),
            q('size', 'Tyre size, e.g. 205/55 R16 (Pro and Advanced)', '205/55 R16'),
            q('offset', 'Skip this many vehicles', 0, { type: 'integer', default: 0 }),
            q('limit', '1–100', 25, { type: 'integer', default: 25, maximum: 100 }),
          ],
          responses: {
            200: {
              description: 'OK',
              headers: {
                'X-RateLimit-Limit': { schema: { type: 'integer' }, description: 'Requests per day of your plan' },
                'X-RateLimit-Remaining': { schema: { type: 'integer' }, description: 'Requests left today (resets 00:00 UTC)' },
              },
              content: { 'application/json': { schema: { $ref: '#/components/schemas/VehicleList' } } },
            },
            400: err('Invalid filter'),
            401: err('Missing or invalid key'),
            402: err('Subscription expired'),
            403: err('IP address not approved for this key, or size search not in your plan'),
            429: err('Daily limit reached'),
          },
        },
      },
      '/makes': {
        get: {
          summary: 'Step 1 of a vehicle picker: makes in your plan (most common first)',
          operationId: 'listMakes',
          responses: { 200: { description: 'OK', content: { 'application/json': { example: { makes: [{ make: 'VW', models: 38 }, { make: 'BMW', models: 31 }], plan: 'pro' } } } }, 401: err('Invalid key'), 403: err('IP not approved'), 429: err('Daily limit reached') },
        },
      },
      '/models': {
        get: {
          summary: 'Step 2: model families of a make with build-year span',
          operationId: 'listModels',
          parameters: [{ ...q('make', 'Make', 'VW'), required: true }],
          responses: { 200: { description: 'OK', content: { 'application/json': { example: { models: [{ make: 'VW', model: 'Golf', verified: true, yearFrom: 1997, yearTo: 2026, generations: 5 }], plan: 'pro' } } } }, 400: err('make missing'), 401: err('Invalid key'), 403: err('IP not approved') },
        },
      },
      '/years': {
        get: {
          summary: 'Step 3: build years and generations of a model',
          operationId: 'listYears',
          parameters: [{ ...q('make', 'Make', 'VW'), required: true }, { ...q('model', 'Model family', 'Golf'), required: true }],
          responses: { 200: { description: 'OK', content: { 'application/json': { example: { make: 'VW', model: 'Golf', verified: true, years: [2024, 2023, 2022], generations: [{ variant: 'Golf 8 (CD)', yearFrom: 2019, yearTo: 2024 }] } } } }, 404: err('Model not in your plan'), 401: err('Invalid key'), 403: err('IP not approved') },
        },
      },
      '/sizes': {
        get: {
          summary: 'Step 4: factory tyre sizes for make + model (+ build year)',
          operationId: 'listSizes',
          parameters: [{ ...q('make', 'Make', 'VW'), required: true }, { ...q('model', 'Model family', 'Golf'), required: true }, q('year', 'Build year', '2018'), q('version', 'Engine/trim from /versions (Pro+)', '2.0 TSI GTI')],
          responses: { 200: { description: 'OK', content: { 'application/json': { example: { make: 'VW', model: 'Golf', year: 2018, verified: true, sizes: [{ size: '205/55 R16', variant: 'Golf 7 (5G)', yearFrom: 2012, yearTo: 2020, axle: 'both', loadIndex: '91', speedIndex: 'V', source: 'Geprüft von Reifexa' }] } } } }, 404: err('Model not in your plan'), 401: err('Invalid key'), 403: err('IP not approved') },
        },
      },
      '/versions': {
        get: {
          summary: 'Engine/trim versions of a model (optional build year), each with standard and optional tyre sizes (Pro and Advanced)',
          operationId: 'listVersions',
          parameters: [{ ...q('make', 'Make', 'VW'), required: true }, { ...q('model', 'Model family', 'Golf'), required: true }, q('year', 'Build year', '2021')],
          responses: { 200: { description: 'OK', content: { 'application/json': { example: { make: 'VW', model: 'Golf', year: 2021, count: 9, versions: [{ generation: 'Golf 8 (CD)', name: '2.0 TSI GTI', fuel: 'petrol', powerKw: 180, yearFrom: 2020, yearTo: 2026, verified: false, sizes: [{ size: '225/40 R18', axle: 'both', standard: true, loadIndex: '92', speedIndex: 'Y', soldInGermany: true }, { size: '235/35 R19', axle: 'both', standard: false, loadIndex: '91', speedIndex: 'Y', soldInGermany: true }] }] } } } }, 403: err('Versions need Pro or Advanced'), 404: err('Model not in your plan'), 401: err('Invalid key') },
        },
      },
      '/usage': {
        get: {
          summary: 'Your plan, requests today and approved IP addresses',
          operationId: 'usage',
          responses: { 200: { description: 'OK', content: { 'application/json': { schema: { $ref: '#/components/schemas/Usage' } } } }, 401: err('Invalid key'), 403: err('IP not approved') },
        },
      },
    },
    components: {
      securitySchemes: { BearerKey: { type: 'http', scheme: 'bearer', description: 'Authorization: Bearer rfx_…' } },
      schemas: {
        Fitment: {
          type: 'object',
          properties: {
            size: { type: 'string', example: '205/55 R16' },
            variant: { type: 'string', example: 'Golf 7 (5G)' },
            yearFrom: { type: 'integer', example: 2012 },
            yearTo: { type: 'integer', example: 2020 },
            axle: { type: 'string', enum: ['both', 'front', 'rear'], example: 'both' },
            loadIndex: { type: 'string', nullable: true, example: '91', description: 'Pro and Advanced' },
            speedIndex: { type: 'string', nullable: true, example: 'V', description: 'Pro and Advanced' },
            source: { type: 'string', example: 'Geprüft von Reifexa (2026-11-25)' },
          },
        },
        Vehicle: {
          type: 'object',
          properties: {
            make: { type: 'string', example: 'VW' },
            model: { type: 'string', example: 'Golf' },
            key: { type: 'string', example: 'vw:golf' },
            verified: { type: 'boolean', example: true },
            fitments: { type: 'array', items: { $ref: '#/components/schemas/Fitment' } },
          },
        },
        VehicleList: {
          type: 'object',
          properties: {
            vehicles: { type: 'array', items: { $ref: '#/components/schemas/Vehicle' } },
            total: { type: 'integer', example: 42 },
            offset: { type: 'integer', example: 0 },
            limit: { type: 'integer', example: 25 },
            plan: { type: 'string', example: 'pro' },
          },
        },
        Usage: {
          type: 'object',
          properties: {
            plan: { type: 'string' }, daily: { type: 'integer' }, usedToday: { type: 'integer' }, remainingToday: { type: 'integer' },
            models: { type: 'integer', nullable: true }, allowedIps: { type: 'array', items: { type: 'string' } },
            paidUntil: { type: 'string', format: 'date-time', nullable: true },
          },
        },
        Error: { type: 'object', properties: { error: { type: 'string', example: 'ip_not_allowed' } } },
      },
    },
  }
}
