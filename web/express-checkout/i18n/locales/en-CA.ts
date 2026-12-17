/* eslint-disable max-len */
export default {
  page: {
    landing: {
      title: 'Pay - BC Government Services',
      h1: 'Preparing your payment...',
      description: 'To make a payment, use the link you received from your service provider.',
      or: 'OR',
      guest: {
        title: 'Pay with Credit Card',
        body: 'No login required. You will get a receipt once your payment is complete.',
        pay: 'Pay',
        processing: 'Redirecting…',
        errors: {
          payFailed: 'Unable to start your payment. Please try again.'
        }
      },
      signIn: {
        title: 'Pay with Service BC Connect',
        body: 'Service BC Connect offers payment services that allow you to:',
        benefitMethods: 'Pay by additional payment methods.',
        benefitHistory: 'Access payment history for your organization.',
        noAccount: 'If you do not have a Service BC Connect account yet, you will be redirected to create one first.',
        bcsc: 'Continue with BC Services Card',
        bceid: 'Continue with BCeID',
        bceidHint: 'Requires an existing BCeID account'
      }
    },
    account: {
      title: 'Select Your Account or Create a New One',
      loading: 'Loading your accounts…',
      errors: {
        noPermission: 'You do not have permission to make payments on this account.',
        linkFailed: 'Unable to link this invoice. Please try again.'
      }
    },
    checkout: {
      title: 'Complete Your Payment',
      selectMethod: 'Select a Payment Method',
      method: {
        cc: 'Credit Card',
        ccSub: 'Pay with your credit card.',
        pad: 'Pre-Authorized Debit',
        padSub: 'Automatically debit a bank account when payments are due.',
        ob: 'Online Banking',
        obSub: 'Pay for products and services through your financial institution\'s website.',
        eft: 'Electronic Funds Transfer',
        eftSub: 'Make payments from your bank account. Statement will be issued monthly.'
      },
      feeSummary: 'Fee Summary',
      serviceFee: 'Service Fee',
      subtotal: 'Subtotal',
      gst: 'GST (5%)',
      totalFees: 'Total Fees',
      confirmAndPay: 'Confirm and Pay',
      processing: 'Processing…',
      completeRequired: 'Please complete required information',
      ob: {
        nextStep: 'You will get step-by-step payment instructions on the next step.',
        paymentInFull: 'BC Registries and Online Services {emphasis} from your financial institution prior to the release of items purchased through this service. Receipt of an online banking payment generally takes 3-4 days from when you make the payment with your financial institution.',
        paymentInFullEmphasis: 'must receive payment in full'
      },
      pad: {
        loading: 'Checking your PAD account…',
        pendingTitle: 'PAD activation in progress',
        pendingBody: 'Your PAD account is being activated (typically 3 business days). Click "Confirm and Pay" below so this invoice is applied to the PAD once activation completes.',
        frozenTitle: 'PAD is currently frozen',
        frozenBody: 'Your PAD account is frozen. Please pick a different payment method or contact support to unfreeze it.',
        pendingEditLocked: 'Banking information can\'t be changed while activation is in progress. Please wait until activation completes to update these details.',
        setupRequiredBadge: 'Set up required',
        notSetUpBody: 'Pre-authorized Debit is not set up for this account. To enable this payment method, visit the ',
        notSetUpLink: 'products and payment page in the account settings',
        bankingInformation: 'Banking Information',
        bankingInfoHelp: 'These are the bank account details on file for this account\'s Pre-Authorized Debit.',
        edit: 'Edit'
      },
      eft: {
        instructionsPrefix: 'To send us a payment through electronic funds transfer (EFT), please read the {link}.',
        instructionsLink: 'Electronic Funds Transfer Payment Instructions',
        onlyMethodNotice: 'Your account is set up to pay by Electronic Funds Transfer only. If you want to update your payment method, go to the {link}. Please settle any outstanding statements and transactions before changing your payment method.',
        productsAndPaymentLink: 'Products and Payment page'
      },
      errors: {
        methodSwitchFailed: 'Unable to update payment method. Please try again.',
        submitFailed: 'Unable to submit payment. Please try again.'
      }
    },
    return: {
      title: 'Processing payment...',
      h1: 'Processing your payment...',
      body: 'Please wait, this can take a few seconds.',
      notCompleted: 'Payment did not complete. Please try again from the checkout page.',
      confirmFailed: 'Unable to confirm your payment. Please contact support.'
    },
    success: {
      title: 'Payment Successful',
      downloading: 'Preparing document…',
      return: 'Return to Previous Site',
      invoiceReferenceLabel: 'Invoice Reference Number',
      downloadFailed: 'Unable to download the document. Please try again.',
      cc: {
        title: 'Payment Successful',
        body: 'Placeholder text that guides users on how to access their documents.',
        dateLabel: 'Date',
        methodLabel: 'Payment method',
        amountLabel: 'Amount paid',
        downloadReceipt: 'Download Receipt'
      },
      pad: {
        title: 'Payment in Progress',
        methodLabel: 'Payment method',
        amountLabel: 'Amount paid',
        body1: '{amount} will be debited from your bank in 2-3 business days.',
        body2: 'Your receipt will become available once the debit is successful.'
      },
      ob: {
        title: 'Payment Pending',
        transactionAmount: 'Transaction Amount',
        balanceDue: 'Balance Due',
        mustBePaidBy: 'Must be paid by {date}.',
        dueDate: '{mustBePaid} We must receive your full payment by this date, or this transaction will be cancelled. Online banking payments can take 2 to 5 days to arrive.',
        description: 'Transaction will be completed when payment is received in full. Online Banking payment methods can expect between {days} for your payment.',
        daysRange: '2-5 days',
        payeeNameLabel: 'Payee Name',
        identifierLabel: 'Payment Identifier',
        identifierPending: 'Generating…',
        howToPayTitle: 'How to pay with online banking:',
        steps: {
          step1: 'Sign in to your financial institution\'s online banking website or app',
          step2: 'Go to the bill payment page',
          step3: 'Add {payee} as payee',
          step4: 'Enter this payment identifier as the account number: {identifier}',
          step5: 'Submit your payment for the balance due'
        },
        downloadInvoice: 'Download Invoice',
        completeNow: 'Would you like to complete transactions immediately?',
        payByCC: 'Pay by credit card',
        switching: 'Redirecting…'
      },
      eft: {
        title: 'Payment Pending',
        methodLabel: 'Payment method',
        amountLabel: 'Amount',
        body: 'You now have access to the requested products or services. This transaction will appear on your next EFT statement.'
      }
    },
    error: {
      invalidLink: 'This payment link is no longer valid.',
      linkInactive: {
        title: 'This payment link is no longer active',
        description: 'This payment link is no longer active. This can happen if the invoice has already been paid, or if the link has expired.'
      }
    }
  },
  padWidget: {
    title: 'Set up Pre-Authorized Debit',
    editTitle: 'Update banking information',
    editSubtitle: 'Updating this information will replace the banking details currently saved for this account.',
    confirmationPeriodBody: 'The Canadian Payment Association requires a 3-business-day confirmation period before your first PAD deduction. The account administrator will receive a written confirmation of the PAD agreement prior to the first deduction.',
    transit: 'Transit Number',
    transitHint: 'Minimum 4 digits',
    institution: 'Institution Number',
    institutionHint: 'Exactly 3 digits',
    account: 'Bank Account Number',
    accountHint: '7 to 12 digits',
    accountEditHint: 'To change, clear the field and re-enter the full account number.',
    tosPrefix: 'I have read, understood and agree to the',
    tosLinkLabel: 'Business Pre-Authorized Debit Terms and Conditions',
    tosSuffix: 'for BC Registry Services.',
    terms: {
      heading: 'Business Pre-Authorized Debit Terms and Conditions Agreement — BC Registries and Online Services',
      loading: 'Loading terms and conditions…',
      loadFailed: 'Unable to load the terms and conditions. Please close this dialog and try again.',
      scrollHint: 'Scroll to the bottom to enable "Agree to terms".',
      agreeButton: 'Agree to terms'
    },
    submit: 'Save banking information',
    updateSubmit: 'Save',
    cancel: 'Cancel',
    submitting: 'Verifying…',
    errors: {
      transit: 'Transit Number must be at least 4 digits.',
      institution: 'Institution Number must be exactly 3 digits.',
      account: 'Account Number must be between 7 and 12 digits.',
      maskedDigits: 'Edited banking information should not contain masked digits (X). Clear the field and re-enter the full account number.',
      verifyFailed: 'Your bank information could not be verified. Please double-check and try again.',
      saveFailed: 'Unable to save your PAD information. Please try again.'
    }
  }
}
