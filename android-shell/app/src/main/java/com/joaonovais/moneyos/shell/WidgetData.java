package com.joaonovais.moneyos.shell;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.text.NumberFormat;
import java.util.ArrayList;
import java.util.Currency;
import java.util.List;
import java.util.Locale;

/**
 * The figures behind the widgets and the quick settings tile.
 *
 * Read from the site's /api/widget through Site, with the session cookie the
 * app's WebView already holds, so a phone that is not logged in gets nothing. The last answer
 * is kept on the phone so a widget still shows something away from home Wi-Fi,
 * always with the time it was read — a figure without its age would pass for
 * today's.
 */
final class WidgetData {
    private static final String KEY_JSON = "widget_json";
    private static final String KEY_READ_AT = "widget_read_at";
    private static final String KEY_PROBLEM = "widget_problem";
    /** When the site was last asked, whatever came back. */
    private static final String KEY_TRIED_AT = "widget_tried_at";
    private static final String KEY_HIDDEN = "widget_amounts_hidden";

    /**
     * Android wakes each kind of widget on its own clock, so nine kinds used to
     * ask the site nine times every half hour. Whoever wakes first reads for
     * all; the others find figures younger than this and only draw.
     */
    static final long SHARED_MS = 25 * 60 * 1000L;
    /** The quick settings panel is opened to look, so its tile accepts less age. */
    static final long TILE_MS = 5 * 60 * 1000L;
    /** One failed try answers for every widget that wakes in the same minute. */
    private static final long RETRY_MS = 60 * 1000L;
    private static final Object READING = new Object();

    static final String PROBLEM_LOGIN = Site.PROBLEM_LOGIN;
    static final String PROBLEM_OFFLINE = Site.PROBLEM_OFFLINE;
    static final String PROBLEM_NO_ADDRESS = Site.PROBLEM_NO_ADDRESS;

    final String currency;
    final double netWorth;
    /** Currencies left out of netWorth and of the slices: no exchange rate. */
    final List<String> unconverted;
    final double recordedValue;
    final double recordedChange;
    final String recordedDate;
    final List<double[]> series = new ArrayList<>();
    final List<String> sliceNames = new ArrayList<>();
    final List<Double> sliceValues = new ArrayList<>();
    /** Index of the slice that gathers the small ones, or -1. */
    final int sliceOther;
    /** False when the site has no investing (the Play edition) or sent nothing about it. */
    final boolean hasInvestments;
    final double investedValue;
    final double investedPnl;
    final double investedPnlPercent;
    /** Part of investedValue that the result says nothing about. */
    final double investedCostUnknown;
    final int positionCount;
    final List<String> topNames = new ArrayList<>();
    final List<Double> topValues = new ArrayList<>();
    /** NaN where no result was measured. */
    final List<Double> topPnl = new ArrayList<>();
    /** Return on cost; NaN where there is no measured cost. */
    final List<Double> topPercent = new ArrayList<>();
    final List<String> allocationNames = new ArrayList<>();
    final List<Double> allocationValues = new ArrayList<>();
    final int allocationOther;
    final List<String> bestNames = new ArrayList<>();
    final List<Double> bestPnl = new ArrayList<>();
    final List<Double> bestPercent = new ArrayList<>();
    final List<String> worstNames = new ArrayList<>();
    final List<Double> worstPnl = new ArrayList<>();
    final List<Double> worstPercent = new ArrayList<>();
    final boolean hasDividends;
    final boolean dividendsAny;
    final List<String> dividendsUnconverted;
    /** NaN in figures from a site that does not send them. */
    final double dividendsReceived;
    final double interestReceived;
    final double dividendsTotal;
    final double dividendsThisYear;
    final int dividendPaymentsThisYear;
    /** Null when no payment is expected. */
    final String nextDividendName;
    final String nextDividendMonth;
    final boolean hasTrades;
    final int tradeCount;
    final double tradeUnrealized;
    final double tradeMargin;
    /** What the result could not include, as the site says it; null when nothing. */
    final String tradeLeftOut;
    final List<String> tradeNames = new ArrayList<>();
    final List<String> tradeSides = new ArrayList<>();
    /** NaN where the platform states none. */
    final List<Double> tradeLeverage = new ArrayList<>();
    final List<Double> tradePnl = new ArrayList<>();
    final String monthLabel;
    final double income;
    final double expenses;
    final double net;
    final List<String> monthUnconverted;
    /** The site answers about budgets, bills and alerts. False for one not updated yet. */
    final boolean hasDaily;
    /** False when there is no monthly budget to speak of. */
    final boolean hasBudget;
    final double budgetLeft;
    final double budgetSpent;
    final double budgetAvailable;
    final double budgetPerDay;
    final int budgetDaysLeft;
    final double budgetPercent;
    final double budgetPace;
    final boolean budgetOver;
    final boolean budgetIncomplete;
    final boolean budgetOthers;
    final int dueCount;
    final List<String> dueNames = new ArrayList<>();
    /** YYYY-MM-DD. */
    final List<String> dueDays = new ArrayList<>();
    final List<Double> dueAmounts = new ArrayList<>();
    final List<String> dueCurrencies = new ArrayList<>();
    /** -1 when the site could not read them, which is not the same as none. */
    final int alertCount;
    final List<String> alertTitles = new ArrayList<>();
    final List<String> alertSeverities = new ArrayList<>();
    /** When the figures were read, in milliseconds. */
    final long readAt;

    private WidgetData(JSONObject json, long readAt) throws JSONException {
        currency = json.getString("currency");
        netWorth = json.getDouble("netWorth");
        unconverted = strings(json.optJSONArray("unconverted"));
        JSONArray points = json.getJSONArray("series");
        for (int i = 0; i < points.length(); i++) {
            series.add(new double[]{i, points.getJSONObject(i).getDouble("value")});
        }
        // The chart has account/holding snapshots, not historical debt balances.
        // Old servers still supply its final point, but no trusted change summary.
        recordedValue = series.isEmpty() ? Double.NaN : series.get(series.size() - 1)[1];
        recordedDate = points.length() == 0 ? "" : points.getJSONObject(points.length() - 1).optString("date", "");
        JSONObject history = json.optJSONObject("history");
        recordedChange = series.size() >= 2 && history != null && "recorded-assets".equals(history.optString("basis"))
                ? history.optDouble("change", Double.NaN) : Double.NaN;
        JSONArray where = json.getJSONArray("where");
        for (int i = 0; i < where.length(); i++) {
            sliceNames.add(where.getJSONObject(i).getString("name"));
            sliceValues.add(where.getJSONObject(i).getDouble("value"));
        }
        sliceOther = otherOf(where);
        // Absent in figures saved by the 0.3.0 app; they read as empty until refreshed.
        JSONObject invested = json.optJSONObject("investments");
        hasInvestments = invested != null;
        investedValue = invested == null ? 0 : invested.getDouble("value");
        investedPnl = invested == null ? 0 : invested.getDouble("pnl");
        investedPnlPercent = invested == null ? 0 : invested.getDouble("pnlPercent");
        investedCostUnknown = invested == null ? 0 : invested.optDouble("costUnknown", 0);
        positionCount = invested == null ? 0 : invested.getInt("count");
        JSONArray top = invested == null ? new JSONArray() : invested.getJSONArray("top");
        for (int i = 0; i < top.length(); i++) {
            JSONObject position = top.getJSONObject(i);
            topNames.add(position.getString("name"));
            topValues.add(position.getDouble("value"));
            topPnl.add(position.isNull("pnl") ? Double.NaN : position.getDouble("pnl"));
            topPercent.add(position.isNull("percent") || !position.has("percent")
                    ? Double.NaN : position.getDouble("percent"));
        }
        allocationOther = otherOf(invested == null ? null : invested.optJSONArray("allocation"));
        if (invested != null) {
            JSONArray allocation = invested.optJSONArray("allocation");
            for (int i = 0; allocation != null && i < allocation.length(); i++) {
                allocationNames.add(allocation.getJSONObject(i).getString("name"));
                allocationValues.add(allocation.getJSONObject(i).getDouble("value"));
            }
            JSONObject moved = invested.optJSONObject("movers");
            if (moved != null) {
                readMovers(moved.getJSONArray("best"), bestNames, bestPnl, bestPercent);
                readMovers(moved.getJSONArray("worst"), worstNames, worstPnl, worstPercent);
            }
        }
        JSONObject dividends = json.optJSONObject("dividends");
        hasDividends = dividends != null;
        dividendsUnconverted = strings(dividends == null ? null : dividends.optJSONArray("unconverted"));
        dividendsReceived = dividends == null ? Double.NaN : dividends.optDouble("distributions", Double.NaN);
        interestReceived = dividends == null ? Double.NaN : dividends.optDouble("interest", Double.NaN);
        dividendsAny = dividends != null && dividends.getBoolean("any");
        dividendsTotal = dividends == null ? 0 : dividends.getDouble("total");
        dividendsThisYear = dividends == null ? 0 : dividends.getDouble("thisYear");
        dividendPaymentsThisYear = dividends == null ? 0 : dividends.getInt("paymentsThisYear");
        JSONObject next = dividends == null ? null : dividends.optJSONObject("next");
        nextDividendName = next == null ? null : next.getString("name");
        nextDividendMonth = next == null ? null : next.getString("month");
        JSONObject trading = json.optJSONObject("trading");
        hasTrades = trading != null;
        tradeCount = trading == null ? 0 : trading.getInt("count");
        tradeUnrealized = trading == null ? 0 : trading.getDouble("unrealized");
        tradeMargin = trading == null ? 0 : trading.getDouble("margin");
        // Absent in figures saved before the site sent it.
        tradeLeftOut = trading == null || trading.isNull("leftOut") ? null : trading.optString("leftOut", null);
        JSONArray trades = trading == null ? new JSONArray() : trading.getJSONArray("top");
        for (int i = 0; i < trades.length(); i++) {
            JSONObject trade = trades.getJSONObject(i);
            tradeNames.add(trade.getString("name"));
            tradeSides.add(trade.optString("side", ""));
            tradeLeverage.add(trade.isNull("leverage") ? Double.NaN : trade.getDouble("leverage"));
            tradePnl.add(trade.isNull("pnl") ? Double.NaN : trade.getDouble("pnl"));
        }
        JSONObject month = json.getJSONObject("month");
        monthLabel = month.getString("label");
        income = month.getDouble("income");
        expenses = month.getDouble("expenses");
        net = month.getDouble("net");
        monthUnconverted = strings(month.optJSONArray("unconverted"));

        JSONArray due = json.optJSONArray("due");
        hasDaily = due != null;
        dueCount = due == null ? 0 : json.optInt("dueCount", due.length());
        for (int i = 0; due != null && i < due.length(); i++) {
            JSONObject payment = due.getJSONObject(i);
            dueNames.add(payment.getString("name"));
            dueDays.add(payment.getString("on"));
            dueAmounts.add(payment.getDouble("amount"));
            dueCurrencies.add(payment.getString("currency"));
        }
        JSONObject budget = json.optJSONObject("budget");
        hasBudget = budget != null;
        budgetLeft = budget == null ? 0 : budget.getDouble("left");
        budgetSpent = budget == null ? 0 : budget.getDouble("spent");
        budgetAvailable = budget == null ? 0 : budget.getDouble("available");
        budgetPerDay = budget == null ? 0 : budget.getDouble("perDay");
        budgetDaysLeft = budget == null ? 0 : budget.getInt("daysLeft");
        budgetPercent = budget == null ? 0 : budget.getDouble("percent");
        budgetPace = budget == null ? 0 : budget.getDouble("pace");
        budgetOver = budget != null && budget.getBoolean("over");
        budgetIncomplete = budget != null && budget.optBoolean("incomplete");
        budgetOthers = budget != null && budget.optBoolean("others");
        JSONObject alerts = json.optJSONObject("alerts");
        alertCount = alerts == null ? -1 : alerts.getInt("count");
        JSONArray waiting = alerts == null ? new JSONArray() : alerts.getJSONArray("top");
        for (int i = 0; i < waiting.length(); i++) {
            alertTitles.add(waiting.getJSONObject(i).getString("title"));
            alertSeverities.add(waiting.getJSONObject(i).optString("severity", ""));
        }
        this.readAt = readAt;
    }

    private static List<String> strings(JSONArray list) {
        List<String> values = new ArrayList<>();
        for (int i = 0; list != null && i < list.length(); i++) values.add(list.optString(i));
        return values;
    }

    /** The site marks that slice, because its name comes translated. */
    private static int otherOf(JSONArray slices) {
        for (int i = 0; slices != null && i < slices.length(); i++) {
            JSONObject slice = slices.optJSONObject(i);
            if (slice != null && (slice.optBoolean("other") || "Other".equals(slice.optString("name")))) return i;
        }
        return -1;
    }

    private static void readMovers(JSONArray list, List<String> names, List<Double> pnl, List<Double> percent)
            throws JSONException {
        for (int i = 0; i < list.length(); i++) {
            JSONObject mover = list.getJSONObject(i);
            names.add(mover.getString("name"));
            pnl.add(mover.getDouble("pnl"));
            percent.add(mover.getDouble("percent"));
        }
    }

    private static SharedPreferences prefs(Context context) {
        return QuickEntry.prefs(context);
    }

    /** The last figures read, or null when there are none. */
    static WidgetData cached(Context context) {
        SharedPreferences prefs = prefs(context);
        String json = prefs.getString(KEY_JSON, null);
        if (json == null) return null;
        try {
            return new WidgetData(new JSONObject(json), prefs.getLong(KEY_READ_AT, 0));
        } catch (JSONException e) {
            return null;
        }
    }

    /** Why the last refresh failed, or null when it worked. */
    static String problem(Context context) {
        return prefs(context).getString(KEY_PROBLEM, null);
    }

    /**
     * Asks the site only when the figures on the phone are older than `age`, or
     * the last try failed, or they come from before the site sent everything.
     * Blocking: call off the main thread.
     */
    static void refreshIfOlder(Context context, long age) {
        // One at a time: whoever waits finds what the first one read.
        synchronized (READING) {
            SharedPreferences prefs = prefs(context);
            long now = System.currentTimeMillis();
            if (within(prefs.getLong(KEY_TRIED_AT, 0), now, RETRY_MS)) return;
            WidgetData data = cached(context);
            if (data != null && data.hasDaily && problem(context) == null && within(data.readAt, now, age)) return;
            refresh(context);
        }
    }

    /** A time in the future (the phone's clock was moved back) counts as old. */
    static boolean within(long then, long now, long age) {
        return then <= now && now - then < age;
    }

    /** Asks the site for fresh figures. Blocking: call off the main thread. */
    static void refresh(Context context) {
        prefs(context).edit().putLong(KEY_TRIED_AT, System.currentTimeMillis()).apply();
        long stamp = Site.sessionStamp();
        SharedPreferences prefs = prefs(context);
        try {
            String body = Site.get(context, "/api/widget");
            new WidgetData(new JSONObject(body), System.currentTimeMillis()); // validates
            synchronized (Site.class) {
              if (!Site.acceptsStamp(stamp)) return;
              prefs.edit()
                    .putString(KEY_JSON, body)
                    .putLong(KEY_READ_AT, System.currentTimeMillis())
                    .remove(KEY_PROBLEM)
                    .apply();
            }
        } catch (Site.Unavailable e) {
            synchronized (Site.class) { if (Site.acceptsStamp(stamp)) recordProblem(prefs, e.reason); }
        } catch (JSONException | RuntimeException e) {
            synchronized (Site.class) { if (Site.acceptsStamp(stamp)) recordProblem(prefs, PROBLEM_OFFLINE); }
        }
    }

    /** Offline readings may stay; a refused session no longer owns a cache. */
    static void recordProblem(SharedPreferences prefs, String reason) {
        SharedPreferences.Editor edit = prefs.edit().putString(KEY_PROBLEM, reason);
        if (PROBLEM_LOGIN.equals(reason) || PROBLEM_NO_ADDRESS.equals(reason)) {
            edit.remove(KEY_JSON).remove(KEY_READ_AT);
        }
        edit.apply();
    }

    /** Whether the widgets and the tile keep amounts to themselves. */
    static boolean amountsHidden(Context context) {
        return prefs(context).getBoolean(KEY_HIDDEN, false);
    }

    static void setAmountsHidden(Context context, boolean hidden) {
        prefs(context).edit().putBoolean(KEY_HIDDEN, hidden).apply();
    }

    /** "•••• €": the currency, and that there is an amount, but not which. */
    static String money(double value, String currency, boolean hidden) {
        return hidden ? money(0, currency).replace("0,00", "••••").replaceFirst("^0(?=\\D)", "••••") : money(value, currency);
    }

    /**
     * An alert's title with any amount in it covered. The site writes amounts
     * there as "123.45 EUR"; both sides of the number are tried so a change of
     * style there does not uncover one here.
     */
    static String covered(String title) {
        return title.replaceAll("\\d[\\d.,\\u00a0\\u202f]*\\s?(?:[A-Z]{3}\\b|\\p{Sc})|\\p{Sc}\\s?\\d[\\d.,\\u00a0\\u202f]*", "••••");
    }

    /** "+8,67%", written like the amounts beside it; no sign on a zero. */
    static String percent(double value, int decimals) {
        NumberFormat format = NumberFormat.getNumberInstance(new Locale("pt", "PT"));
        format.setMinimumFractionDigits(decimals);
        format.setMaximumFractionDigits(decimals);
        String number = format.format(Math.abs(value));
        boolean zero = number.matches("[0,.]*");
        return (zero ? "" : value > 0 ? "+" : "−") + number + "%";
    }

    /** As the site writes money: pt-PT, and dollars as "$" rather than "US$". */
    static String money(double value, String currency) {
        NumberFormat format = NumberFormat.getCurrencyInstance(new Locale("pt", "PT"));
        try {
            format.setCurrency(Currency.getInstance(currency));
        } catch (IllegalArgumentException ignored) {
            // Unknown code: the number still reads, with the default symbol.
        }
        return format.format(value).replace("US$", "$");
    }
}
