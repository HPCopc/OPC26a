import { util } from '@aws-appsync/utils';

// Ads to show right now: switched on and within their start/end dates
// (US Eastern, both days included). A few dozen rows at most, so a scan is
// fine. Ads that aren't running are never sent to the public site.
export function request() {
  return {
    operation: 'Scan',
    limit: 1000,
    filter: {
      expression: '#active = :true',
      expressionNames: { '#active': 'isActive' },
      expressionValues: util.dynamodb.toMapValues({ ':true': true }),
    },
  };
}

export function response(ctx) {
  if (ctx.error) util.error(ctx.error.message, ctx.error.type);
  const today = util.time.nowFormatted('yyyy-MM-dd', 'America/New_York');
  return ctx.result.items.filter(
    (ad) => (!ad.startDate || ad.startDate <= today) && (!ad.endDate || ad.endDate >= today),
  );
}
