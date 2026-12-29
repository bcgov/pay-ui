export default {
  // Overrides the nuxt-base default breadcrumb ("Service BC Connect")
  connect: {
    breadcrumb: {
      default: 'PAY Insights'
    }
  },
  header: {
    logout: 'Log out'
  },
  dashboard: {
    refresh: 'Refresh',
    generated: 'Checked {time}',
    forbidden: 'You do not have access to this page.'
  },
  page: {
    home: {
      title: 'PAY Insights - BC Registries',
      h1: 'PAY Insights',
      description: 'Read-only operational reports for PAY.',
      reports: 'Reports',
      view: 'View report',
      dashboards: 'Dashboards',
      dashboardList: {
        nsf: {
          title: 'NSF and PAD accounts',
          description: 'Accounts whose PAD return or NSF state is wrong, checked against CAS.'
        }
      },
      warehouse: {
        checking: 'Checking data warehouse…',
        connected: 'Data warehouse connected',
        unavailable: 'Data warehouse unavailable — reports may not load'
      }
    },
    nsf: {
      title: 'NSF and PAD accounts - PAY Insights',
      h1: 'NSF and PAD accounts',
      description: 'Accounts whose PAD return or NSF state needs attention. Pay finds the candidates; '
        + 'CAS amount due decides whether anything is still owing. Numbers CAS shows as settled are left out, '
        + 'except re-debit loops and returns left as paid: there CAS $0 is not proof of payment.',
      lookback: 'PAD activity',
      days: 'Last {count} days',
      allTime: 'All time',
      category: 'Show',
      all: 'All issues',
      cfsOff: 'CAS is not connected: nothing was checked against CAS, so re-debit cycles include numbers already paid.',
      loading: 'Checking pay and CAS… this can take a minute.',
      error: 'Unable to load the NSF dashboard. Please try again later.',
      empty: 'Nothing needs attention.',
      accounts: '{count} accounts',
      numbers: '{count} invoice numbers',
      account: 'Account',
      issues: 'Issues',
      casDue: 'CAS amount due',
      lastActivity: 'Last activity',
      invoiceNumber: 'Invoice number',
      payAmount: 'Pay amount',
      returns: 'Returns (recorded in pay)',
      maxReturns: 'Most returns (recorded in pay)',
      returnsNote: 'Returns are counted from pay\'s records. Since pay v2.2.3 (December 10, 2026), a repeat return '
        + 'of an invoice already returned is not recorded, so counts after that date are lower than in the CAS files.',
      casVerdict: 'CAS',
      detail: 'Detail',
      categories: {
        swallowedReturn: 'Return left as paid',
        redebitCycle: 'Re-debit cycle',
        padStop: 'Needs PAD Stop',
        suspendedZero: 'Suspended, $0 owing'
      },
      categoryHelp: {
        swallowedReturn: 'PAD was returned but the invoices are still PAID in pay. '
          + 'The customer owes this and does not see it.',
        redebitCycle: 'Returned more than once, or paid in pay while CAS still has a balance. '
          + 'CAS keeps re-debiting; a $0 balance between attempts is not a payment.',
        padStop: 'Account is frozen but CAS still debits these invoices. Ask CAS to set each one to PAD Stop.',
        suspendedZero: 'Account is locked for NSF but has nothing left to pay. Unlock it.'
      },
      verdicts: {
        outstanding: 'Owing',
        settled: 'Settled',
        notFound: 'Not in CAS',
        unknown: 'Check failed',
        unchecked: 'Not checked'
      }
    },
    report: {
      back: 'Back to reports',
      export: 'Export CSV',
      loading: 'Loading report…',
      from: 'From',
      to: 'To',
      total: 'Total {label}',
      empty: 'No results for these filters.',
      error: 'Unable to load the report. Please try again later.',
      truncated: 'Showing the first {count} of {total} rows. Totals include all rows. '
        + 'Narrow the filters or export to CSV for more.'
    }
  }
}
