import type { RoutingSlipComments, UpdateCommentsParams,
  RoutingSlipCommentResponse, CancelRoutingSlipInvoiceResponse,
  UpdateRoutingSlipRefundResponse, SearchRoutingSlipResponse, LinkedRoutingSlips,
  FilingType, GetFeeRequestParams, SearchRoutingSlipParams,
  RoutingSlipEventsResponse } from '~/interfaces/routing-slip'

export const usePayApi = () => {
  const nuxtApp = useNuxtApp()
  const $payApi = (nuxtApp.$payApiWithErrorHandling || nuxtApp.$payApi) as typeof nuxtApp.$payApi

  async function getCodes<T>(codeType: string): Promise<T[]> {
    const res = await $payApi<{ codes: T[] }>(`/codes/${codeType}`)
    return res.codes
  }

  async function getRoutingSlip(
    routingNumber: string,
    options?: { showErrorToast?: boolean }
  ): Promise<RoutingSlip | undefined> {
    return $payApi(`/fas/routing-slips/${routingNumber}`, options as Record<string, unknown>)
  }

  async function getRoutingSlipV2(
    routingNumber: string,
    options?: { showErrorToast?: boolean }
  ): Promise<RoutingSlip | undefined> {
    // Absolute URL so it bypasses the v1 baseURL of $payApi while still going through the server proxy
    const { payApiUrl } = useRuntimeConfig().public
    const url = new URL(`${payApiUrl}/api/v2/fas/routing-slips/${routingNumber}`, useRequestURL().origin).href
    return $payApi(url, options as Record<string, unknown>)
  }

  async function postRoutingSlip(payload: CreateRoutingSlipPayload): Promise<RoutingSlip> {
    return nuxtApp.$payApi('/fas/routing-slips', {
      method: 'POST',
      body: payload
    })
  }

  async function postLinkRoutingSlip(body: LinkRoutingSlipParams): Promise<void> {
    return $payApi('/fas/routing-slips/links', {
      method: 'POST',
      body,
      showErrorToast: false
    })
  }

  async function postSearchRoutingSlip(body: SearchRoutingSlipParams): Promise<SearchRoutingSlipResponse> {
    return $payApi<SearchRoutingSlipResponse>('/fas/routing-slips/queries', {
      method: 'POST',
      body
    })
  }

  async function createRoutingSlip(
    routingSlipRequest: RoutingSlip
  ): Promise<RoutingSlip> {
    return $payApi<RoutingSlip>('/fas/routing-slips', { method: 'POST', body: routingSlipRequest })
  }

  async function adjustRoutingSlip(
    payments: Payment[],
    routingSlipNumber: string
  ): Promise<RoutingSlip> {
    const payload = {
      status: SlipStatus.CORRECTION,
      payments: payments
    }
    return $payApi<RoutingSlip>(
      `/fas/routing-slips/${routingSlipNumber}?action=${PatchActions.UPDATE_STATUS}`,
      { method: 'PATCH', body: payload })
  }

  async function updateRoutingSlipStatus(
    code: string,
    routingSlipNumber: string
  ): Promise<RoutingSlip> {
    return $payApi<RoutingSlip>(
      `/fas/routing-slips/${routingSlipNumber}?action=updateStatus`,
      { method: 'PATCH', body: { status: code } }
    )
  }

  async function updateRoutingSlipRefundStatus(
    code: string,
    routingSlipNumber: string
  ): Promise<RoutingSlip> {
    try {
      const response = await $payApi(
        `/fas/routing-slips/${routingSlipNumber}?action=updateRefundStatus`,
        { method: 'PATCH', body: { refund_status: code } }
      )
      return response as RoutingSlip
    } catch (error) {
      console.error('Routing slip refund status update failed', error)
      throw error
    }
  }

  async function getRoutingSlipComments(
    slipNumber: string
  ): Promise<RoutingSlipComments> {
    const response = await $payApi<RoutingSlipComments>(
      `/fas/routing-slips/${slipNumber}/comments`
    )
    return response
  }

  async function getRoutingSlipEvents(
    slipNumber: string
  ): Promise<RoutingSlipEventsResponse> {
    return $payApi<RoutingSlipEventsResponse>(
      `/fas/routing-slips/${slipNumber}/events`
    )
  }

  async function updateRoutingSlipComments(
    data: UpdateCommentsParams,
    slipNumber: string
  ): Promise<RoutingSlipCommentResponse | null> {
    try {
      const response = await $payApi<RoutingSlipCommentResponse>(
        `/fas/routing-slips/${slipNumber}/comments`,
        { method: 'POST', body: data }
      )
      if (response) {
        return response
      }
      return null
    } catch (error) {
      console.error('Failed to update routing slip comments', error)
      throw error
    }
  }

  async function updateRoutingSlipRefund(
    details: string,
    routingSlipNumber: string
  ): Promise<UpdateRoutingSlipRefundResponse> {
    return $payApi<UpdateRoutingSlipRefundResponse>(
      `/fas/routing-slips/${routingSlipNumber}/refunds`,
      { method: 'POST', body: details }
    )
  }

  async function saveLinkRoutingSlip(
    linkRoutingSlip: LinkRoutingSlipParams
  ): Promise<void> {
    return $payApi(
      '/fas/routing-slips/links',
      { method: 'POST', body: linkRoutingSlip }
    )
  }

  async function getLinkedRoutingSlips(
    routingSlipNumber: string
  ): Promise<LinkedRoutingSlips | undefined> {
    return $payApi<LinkedRoutingSlips>(
      `/fas/routing-slips/${routingSlipNumber}/links`,
      { method: 'GET' }
    )
  }

  async function getDailyReport(
    selectedDate: string,
    type: string = 'application/pdf'
  ): Promise<Blob> {
    const headers = {
      Accept: type
    }
    return $payApi(
      `/fas/routing-slips/${selectedDate}/reports`,
      { method: 'POST', headers }
    )
  }

  async function getSearchFilingType(
    searchParams: string
  ): Promise<FilingType[]> {
    const response = await $payApi<FilingTypeResponse>(
      `/fees/schedules?description=${searchParams}`,
      { method: 'GET' }
    )
    return response.items
  }

  async function getFeeByCorpTypeAndFilingType(
    getFeeRequestParams: GetFeeRequestParams
  ): Promise<FeeResponse> {
    const requestParams = commonUtil.createQueryParams(getFeeRequestParams.requestParams as Record<string, string>)
    return $payApi(
      `/fees/${getFeeRequestParams.corpTypeCode}/${getFeeRequestParams.filingTypeCode}?${requestParams}`,
      { method: 'GET' }
    )
  }

  async function saveManualTransactions(
    transactions: TransactionParams
  ): Promise<Invoice> {
    return $payApi(
      '/payment-requests',
      { method: 'POST', body: transactions }
    )
  }

  async function cancelRoutingSlipInvoice(
    invoiceId: number
  ): Promise<CancelRoutingSlipInvoiceResponse> {
    return $payApi<CancelRoutingSlipInvoiceResponse>(
      `/payment-requests/${invoiceId}/refunds`,
      { method: 'POST' }
    )
  }

  return {
    getCodes,
    getRoutingSlip,
    getRoutingSlipV2,
    postRoutingSlip,
    postLinkRoutingSlip,
    postSearchRoutingSlip,
    createRoutingSlip,
    adjustRoutingSlip,
    updateRoutingSlipStatus,
    updateRoutingSlipRefundStatus,
    getRoutingSlipComments,
    getRoutingSlipEvents,
    updateRoutingSlipComments,
    updateRoutingSlipRefund,
    saveLinkRoutingSlip,
    getLinkedRoutingSlips,
    getDailyReport,
    getSearchFilingType,
    getFeeByCorpTypeAndFilingType,
    saveManualTransactions,
    cancelRoutingSlipInvoice
  }
}
