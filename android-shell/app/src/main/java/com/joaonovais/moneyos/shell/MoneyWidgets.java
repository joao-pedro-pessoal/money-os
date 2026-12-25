package com.joaonovais.moneyos.shell;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Paint;
import android.os.Bundle;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.StaticLayout;
import android.text.TextPaint;
import android.text.TextUtils;
import android.text.format.DateUtils;
import android.text.style.ForegroundColorSpan;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;

import java.util.List;

/**
 * The home-screen widgets with figures: dashboard, net worth over time, where
 * the money is, this month's cash flow, what the budgets still allow, what is
 * about to be paid, alerts, and five about investing: the portfolio, allocation
 * by asset type, winners and losers, dividends and open trades.
 *
 * Each draws from the last figures read (see WidgetData) straight away. Android
 * wakes them about every half hour, and one read serves them all. Tapping a
 * widget opens the matching page; tapping ↻ asks the site again, and so does
 * leaving the app, which is when something may have been recorded.
 *
 * Nothing is cut to fit: Card measures what is left and draws only what goes in
 * whole. A total that is short always says so, in a line or in the status.
 */
public final class MoneyWidgets {
    static final String ACTION_REFRESH = "app.moneyos.finance.WIDGET_REFRESH";

    private static final Class<?>[] ALL = {
            Dashboard.class, NetWorth.class, WhereMoney.class, CashFlow.class, Investments.class,
            Allocation.class, Movers.class, Dividends.class, OpenTrades.class,
            StillToSpend.class, ToPay.class, AlertList.class,
    };

    private MoneyWidgets() {}

    public static class Dashboard extends Base {
        @Override int kind() { return 0; }
    }

    public static class NetWorth extends Base {
        @Override int kind() { return 1; }
    }

    public static class WhereMoney extends Base {
        @Override int kind() { return 2; }
    }

    public static class CashFlow extends Base {
        @Override int kind() { return 3; }
    }

    public static class Investments extends Base {
        @Override int kind() { return 4; }
    }

    public static class Allocation extends Base {
        @Override int kind() { return 5; }
    }

    public static class Movers extends Base {
        @Override int kind() { return 6; }
    }

    public static class Dividends extends Base {
        @Override int kind() { return 7; }
    }

    public static class OpenTrades extends Base {
        @Override int kind() { return 8; }
    }

    public static class StillToSpend extends Base {
        @Override int kind() { return 9; }
    }

    public static class ToPay extends Base {
        @Override int kind() { return 10; }
    }

    public static class AlertList extends Base {
        @Override int kind() { return 11; }
    }

    /** Reads new figures and redraws every widget. Returns at once. */
    static void refreshAll(Context context) {
        Context app = context.getApplicationContext();
        if (!hasAny(app)) return;
        new Thread(() -> {
            WidgetData.refresh(app);
            drawAll(app);
        }, "money-os-widgets").start();
    }

    private static boolean hasAny(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        for (Class<?> type : ALL) {
            if (manager.getAppWidgetIds(new ComponentName(context, type)).length > 0) return true;
        }
        return false;
    }

    static void drawAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        for (int kind = 0; kind < ALL.length; kind++) {
            int[] ids = manager.getAppWidgetIds(new ComponentName(context, ALL[kind]));
            for (int id : ids) draw(context, manager, id, kind);
            // The Investments list reads the figures itself; tell it they changed.
            if (kind == 4 && ids.length > 0) manager.notifyAppWidgetViewDataChanged(ids, R.id.widget_items);
        }
    }

    abstract static class Base extends AppWidgetProvider {
        abstract int kind();

        @Override
        public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
            for (int id : ids) draw(context, manager, id, kind());
            PendingResult result = goAsync();
            new Thread(() -> {
                try {
                    WidgetData.refreshIfOlder(context, WidgetData.SHARED_MS);
                    drawAll(context);
                } finally {
                    result.finish();
                }
            }, "money-os-widgets").start();
        }

        @Override
        public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
            draw(context, manager, id, kind());
        }

        @Override
        public void onReceive(Context context, Intent intent) {
            if (ACTION_REFRESH.equals(intent.getAction())) {
                PendingResult result = goAsync();
                new Thread(() -> {
                    try {
                        WidgetData.refresh(context);
                        drawAll(context);
                    } finally {
                        result.finish();
                    }
                }, "money-os-widgets").start();
                return;
            }
            super.onReceive(context, intent);
        }
    }

    // ------------------------------------------------------------ drawing

    private static final String[] TITLES = {"Money OS", "Recorded value", "Where the money is", "Cash flow",
            "Investments", "Allocation", "Winners & losers", "Dividends", "Open trades",
            "You can still spend", "To pay", "Alerts"};
    private static final String[] PATHS = {"/", "/analytics", "/", "/transactions",
            "/investments", "/investments/analysis", "/investments", "/investments/dividends", "/positions",
            "/budgets", "/subscriptions", "/"};

    /** Whether a kind uses the donut layout. */
    private static boolean isDonut(int kind) {
        return kind == 2 || kind == 5;
    }

    /**
     * One widget being drawn, and the height it still has.
     *
     * Sizes in dp come from the layouts; text is measured in the phone's own
     * font size, so large text drops a line instead of cutting it.
     */
    private static final class Card {
        final Context context;
        final RemoteViews views;
        final int widthDp;
        final float density;
        final boolean hidden;
        private final float textScale;
        private float left;
        /** Set when a total is short and there was no room to say of what. */
        boolean incomplete;

        Card(Context context, RemoteViews views, int widthDp, int heightDp, boolean hidden) {
            this.context = context;
            this.views = views;
            this.widthDp = widthDp;
            this.hidden = hidden;
            density = context.getResources().getDisplayMetrics().density;
            textScale = context.getResources().getConfiguration().fontScale;
            // The shortest widgets give up some of the border to keep the status whole.
            int border = heightDp < 116 ? 4 : 10;
            int side = Math.round(14 * density), edge = Math.round(border * density);
            views.setViewPadding(R.id.widget_root, side, edge, side, edge);
            // The border, the title row and the status under it all.
            left = heightDp - 2 * border - Math.max(28, 17 * textScale) - 4 - 16 * textScale;
        }

        String text(String source) {
            return LocalText.text(context, source);
        }

        String money(double value, String currency) {
            return WidgetData.money(value, currency, hidden);
        }

        CharSequence signed(String label, double value, String currency) {
            return MoneyWidgets.signed(label, value, currency, hidden);
        }

        void value(CharSequence text, int sizeSp) {
            views.setViewVisibility(R.id.widget_value, View.VISIBLE);
            views.setTextViewText(R.id.widget_value, text);
            // A long amount gets smaller rather than losing its last digits.
            TextPaint paint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
            paint.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
            paint.setTextSize(sizeSp * density * textScale);
            float room = (widthDp - 30) * density / Math.max(1, paint.measureText(text, 0, text.length()));
            views.setTextViewTextSize(R.id.widget_value, TypedValue.COMPLEX_UNIT_SP, room >= 1 ? sizeSp : Math.max(12, sizeSp * room));
            left -= sizeSp * 1.35f * textScale;
        }

        /** Shows the text whole, on up to three lines, or not at all. */
        private boolean line(int id, CharSequence text) {
            TextPaint paint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
            paint.setTextSize(12 * density * textScale);
            int width = Math.round((widthDp - 28) * density);
            int lines = StaticLayout.Builder.obtain(text, 0, text.length(), paint, width).build().getLineCount();
            float height = 2 + 16 * textScale * lines;
            if (lines > 3 || height > left) return false;
            left -= height;
            views.setViewVisibility(id, View.VISIBLE);
            views.setTextViewText(id, text);
            return true;
        }

        boolean sub(CharSequence text) {
            return line(R.id.widget_sub, text);
        }

        boolean note(CharSequence text) {
            return line(R.id.widget_note, text);
        }

        /** What a figure above leaves out. With no room, the status says "Incomplete". */
        void warn(String text) {
            if (!line(R.id.widget_warning, text)) incomplete = true;
        }

        void warnCurrencies(java.util.Collection<String> currencies) {
            if (currencies.isEmpty()) return;
            warn(text("Not counting {0}: no exchange rate").replace("{0}", String.join(", ", currencies)));
        }

        /** Whether `count` rows of this kind still fit. */
        private int fit(float each) {
            return Math.max(0, (int) ((left - 4) / each));
        }

        int rowsLeft() {
            return fit(9 + 17 * textScale);
        }

        int barRowsLeft() {
            return fit(17 + 17 * textScale);
        }

        int legendLinesLeft() {
            return fit(2 + 16 * textScale);
        }

        void row(CharSequence name, CharSequence value, int valueColor, boolean first) {
            RemoteViews row = new RemoteViews(context.getPackageName(), R.layout.widget_line);
            row.setViewVisibility(R.id.line_divider, first ? View.GONE : View.VISIBLE);
            row.setTextViewText(R.id.line_name, name);
            row.setTextViewText(R.id.line_value, value);
            row.setTextColor(R.id.line_value, valueColor);
            views.addView(R.id.widget_rows, row);
            left -= 9 + 17 * textScale;
        }

        void bar(double share, double mark, int color) {
            RemoteViews bar = new RemoteViews(context.getPackageName(), R.layout.widget_bar);
            bar.setImageViewBitmap(R.id.bar_image,
                    Charts.bar(share, mark, color, Math.round((widthDp - 28) * density), density));
            views.addView(R.id.widget_rows, bar);
            left -= mark >= 0 ? 18 : 8;
        }

        /** The history line in whatever height is left; nothing in a sliver. */
        void chart(List<double[]> series) {
            // The shape says how an amount moved, so it goes with the amounts.
            if (hidden || left < 30 || series.size() < 2) return;
            views.setViewVisibility(R.id.widget_chart, View.VISIBLE);
            views.setImageViewBitmap(R.id.widget_chart, Charts.line(series,
                    Math.round((widthDp - 28) * density), Math.round((left - 6) * density), density));
        }
    }

    private static void draw(Context context, AppWidgetManager manager, int id, int kind) {
        Bundle options = manager.getAppWidgetOptions(id);
        int widthDp = Math.max(160, options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250));
        int heightDp = Math.max(90, options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 150));

        RemoteViews views = new RemoteViews(context.getPackageName(),
                isDonut(kind) ? R.layout.widget_where : kind == 4 ? R.layout.widget_investments : R.layout.widget_money);
        views.setTextViewText(R.id.widget_title, LocalText.text(context, TITLES[kind]));
        views.setOnClickPendingIntent(R.id.widget_root, openPage(context, PATHS[kind], kind));
        views.setOnClickPendingIntent(R.id.widget_refresh, refresh(context, ALL[kind], kind));
        // The launcher draws over the last picture of the same layout, so what
        // is not said again has to be cleared.
        for (int part : new int[]{R.id.widget_sub, R.id.widget_warning}) views.setViewVisibility(part, View.GONE);
        if (kind != 4 && !isDonut(kind)) {
            views.removeAllViews(R.id.widget_rows);
            views.setViewVisibility(R.id.widget_note, View.GONE);
        }
        if (kind != 4) views.setViewVisibility(R.id.widget_chart, View.GONE);

        WidgetData data = WidgetData.cached(context);
        String problem = WidgetData.problem(context);
        Card card = new Card(context, views, widthDp, heightDp, WidgetData.amountsHidden(context));

        if (kind == 4) {
            // Every position, in a list that scrolls inside the widget.
            Intent rows = new Intent(context, PositionsListService.class)
                    .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
            rows.setData(android.net.Uri.parse(rows.toUri(Intent.URI_INTENT_SCHEME)));
            views.setRemoteAdapter(R.id.widget_items, rows);
            views.setEmptyView(R.id.widget_items, R.id.widget_empty);
            views.setPendingIntentTemplate(R.id.widget_items, rowTemplate(context));
            // "No positions" is an answer; without one the status says why.
            views.setTextViewText(R.id.widget_empty,
                    data != null && data.hasInvestments ? card.text("No positions yet") : "");
        }

        if (data == null) {
            card.value("—", 24);
            if (isDonut(kind)) views.setTextViewText(R.id.widget_legend, "");
        } else if (!known(kind, data)) {
            card.value("—", 24);
            if (isDonut(kind)) views.setTextViewText(R.id.widget_legend, "");
            card.sub(card.text(kind >= 9 ? "Not available right now" : "Not available in this version"));
        } else {
            fill(card, kind, data);
        }
        // Half a position is not a list.
        if (kind == 4) views.setViewVisibility(R.id.widget_list, card.left < 12 + 34 * card.textScale ? View.INVISIBLE : View.VISIBLE);
        views.setTextViewText(R.id.widget_status, status(context, data, problem, card.incomplete));
        manager.updateAppWidget(id, views);
    }

    /** Whether the site said anything about this subject. Silence is not a zero. */
    private static boolean known(int kind, WidgetData data) {
        switch (kind) {
            case 4: case 5: case 6: return data.hasInvestments;
            case 7: return data.hasDividends;
            case 8: return data.hasTrades;
            case 9: case 10: return data.hasDaily;
            case 11: return data.alertCount >= 0;
            default: return true;
        }
    }

    private static void fill(Card card, int kind, WidgetData data) {
        String currency = data.currency;
        switch (kind) {
            case 0: { // Dashboard: net worth, and how this month is going.
                card.value(card.money(data.netWorth, currency), 24);
                java.util.TreeSet<String> missing = new java.util.TreeSet<>(data.unconverted);
                missing.addAll(data.monthUnconverted);
                card.warnCurrencies(missing);
                card.sub(card.signed(card.text("This month "), data.net, currency));
                history(card, data);
                break;
            }
            case 1: { // Recorded values: compare only points with the same historical basis.
                card.value(Double.isFinite(data.recordedValue) ? card.money(data.recordedValue, currency) : "—", 24);
                card.sub(Double.isFinite(data.recordedChange)
                        ? card.signed(card.text("Since tracking began "), data.recordedChange, currency)
                        : card.text("Change unavailable"));
                history(card, data);
                break;
            }
            case 2: // Where the money is: a donut and the biggest places.
                donut(card, data.sliceNames, data.sliceValues, data.sliceOther, currency, "Nothing held yet", data.unconverted);
                break;
            case 5: // Allocation: the portfolio by asset type.
                donut(card, data.allocationNames, data.allocationValues, data.allocationOther, currency, "No positions yet",
                        java.util.Collections.emptyList());
                break;
            case 4: { // Investments: what is held, how it is doing, and every position below.
                card.value(card.money(data.investedValue, currency), 24);
                if (data.investedCostUnknown > 0.005) {
                    card.warn(card.text("Not counting {0} with no recorded cost")
                            .replace("{0}", card.money(data.investedCostUnknown, currency)));
                }
                SpannableStringBuilder sub = new SpannableStringBuilder(card.signed(card.text("Unrealized "), data.investedPnl, currency));
                if (data.investedPnl != 0) {
                    append(sub, "  " + WidgetData.percent(data.investedPnlPercent, 2), toneOf(data.investedPnl));
                }
                card.sub(sub);
                break;
            }
            case 6: { // Winners & losers: return on cost, best and worst.
                boolean any = !data.bestNames.isEmpty();
                card.value(any ? data.bestNames.get(0) + "  " + WidgetData.percent(data.bestPercent.get(0), 1) : "—", 24);
                card.sub(card.text(any || !data.worstNames.isEmpty() ? "Best and worst on what they cost" : "No measured results yet"));
                int room = card.rowsLeft();
                int worst = Math.min(data.worstNames.size(), room / 2);
                int best = Math.min(data.bestNames.size(), room - worst);
                for (int i = 0; i < best; i++) mover(card, data.bestNames.get(i), data.bestPercent.get(i), data.bestPnl.get(i), currency, i == 0);
                for (int i = 0; i < worst; i++) mover(card, data.worstNames.get(i), data.worstPercent.get(i), data.worstPnl.get(i), currency, best + i == 0);
                break;
            }
            case 7: { // Dividends: this year, all received, and what should come next.
                card.value(card.money(data.dividendsThisYear, currency), 24);
                card.warnCurrencies(data.dividendsUnconverted);
                card.sub(data.dividendsAny
                        ? card.text("This year") + " · " + data.dividendPaymentsThisYear
                                + card.text(data.dividendPaymentsThisYear == 1 ? " payment" : " payments")
                        : card.text("No distributions on record yet"));
                if (!data.dividendsAny) break;
                int room = card.rowsLeft();
                if (room-- > 0) {
                    boolean split = !Double.isNaN(data.dividendsReceived);
                    card.row(card.text(split ? "Dividends, all time" : "Received, all time"),
                            card.money(split ? data.dividendsReceived : data.dividendsTotal, currency), Charts.INK, true);
                }
                if (data.nextDividendName != null && room-- > 0) {
                    card.row(data.nextDividendName, "~ " + monthOf(card.context, data.nextDividendMonth), Charts.ACCENT, false);
                }
                if (data.interestReceived > 0 && room > 0) {
                    card.row(card.text("Interest, all time"), card.money(data.interestReceived, currency), Charts.INK, false);
                }
                break;
            }
            case 8: { // Open trades: what the leveraged positions are doing now.
                card.value(card.signed("", data.tradeUnrealized, currency), 24);
                // A total that is short says so, first, rather than passing for the whole.
                if (data.tradeLeftOut != null) card.warn(data.tradeLeftOut);
                card.sub(data.tradeNames.isEmpty() ? card.text("No open trades")
                        : data.tradeCount + card.text(" open · margin ") + card.money(data.tradeMargin, currency));
                int shown = Math.min(card.rowsLeft(), data.tradeNames.size());
                for (int i = 0; i < shown; i++) {
                    SpannableStringBuilder name = new SpannableStringBuilder(data.tradeNames.get(i)).append(" ");
                    boolean isLong = "long".equals(data.tradeSides.get(i));
                    append(name, card.text(isLong ? "Long" : "Short"), isLong ? Charts.GREEN : Charts.RED);
                    double leverage = data.tradeLeverage.get(i);
                    if (!Double.isNaN(leverage)) append(name, " " + Math.round(leverage) + "x", Charts.MUTED);
                    double result = data.tradePnl.get(i);
                    card.row(name, Double.isNaN(result) ? "—" : card.signed("", result, currency), Charts.MUTED, i == 0);
                }
                break;
            }
            case 9: { // You can still spend: the month's budgets in one figure.
                if (!data.hasBudget) {
                    card.value("—", 24);
                    card.sub(card.text("Set a monthly budget to see how much you can still spend."));
                    break;
                }
                card.value(card.money(data.budgetLeft, currency), 24);
                if (data.budgetIncomplete) card.warn(card.text("Incomplete total — missing exchange rates."));
                card.sub(data.budgetLeft <= 0 ? card.text("This month's budgets are used up.")
                        : data.budgetDaysLeft == 1 ? card.text("until the end of today")
                        : card.text("about {0} a day, for {1} days")
                                .replace("{0}", card.money(data.budgetPerDay, currency))
                                .replace("{1}", String.valueOf(data.budgetDaysLeft)));
                if (card.barRowsLeft() < 1) break;
                card.bar(data.budgetPercent / 100, data.budgetPace / 100, data.budgetOver ? Charts.RED : Charts.ACCENT);
                card.row(card.text("{0} of {1}").replace("{0}", card.money(data.budgetSpent, currency))
                        .replace("{1}", card.money(data.budgetAvailable, currency)), "", Charts.MUTED, true);
                if (data.budgetOthers) card.note(card.text("Only monthly budgets are in this figure."));
                break;
            }
            case 10: { // To pay: the next bills and subscriptions, each in its own currency.
                if (data.dueNames.isEmpty()) {
                    card.sub(card.text("Nothing to pay in the next 31 days"));
                    break;
                }
                card.views.setTextViewText(R.id.widget_title, card.text(TITLES[kind]) + " · " + data.dueCount);
                int shown = Math.min(card.rowsLeft(), data.dueNames.size());
                for (int i = 0; i < shown; i++) {
                    java.time.LocalDate today = java.time.LocalDate.now(), day = dayOf(data.dueDays.get(i));
                    boolean late = day != null && day.isBefore(today);
                    boolean soon = day != null && !late && !day.isAfter(today.plusDays(1));
                    String when = late ? card.text("late") : !soon ? shortDay(card.context, data.dueDays.get(i))
                            : card.text(day.equals(today) ? "today" : "tomorrow");
                    // Too narrow for a name, a day and an amount: the name and the day.
                    card.row(data.dueNames.get(i), card.widthDp < 200 ? when
                                    : when + " · " + card.money(data.dueAmounts.get(i), data.dueCurrencies.get(i)),
                            late ? Charts.RED : soon ? Charts.AMBER : Charts.INK, i == 0);
                }
                break;
            }
            case 11: { // Alerts: what the phone's notifications would say.
                if (data.alertCount == 0) {
                    card.sub(card.text("Nothing needs your attention"));
                    break;
                }
                card.value(card.text("{0} to look at").replace("{0}", String.valueOf(data.alertCount)), 20);
                int shown = Math.min(card.rowsLeft(), data.alertTitles.size());
                for (int i = 0; i < shown; i++) {
                    String severity = data.alertSeverities.get(i);
                    SpannableStringBuilder name = new SpannableStringBuilder();
                    append(name, "● ", "danger".equals(severity) ? Charts.RED : "warning".equals(severity) ? Charts.AMBER : Charts.MUTED);
                    name.append(card.hidden ? WidgetData.covered(data.alertTitles.get(i)) : data.alertTitles.get(i));
                    card.row(name, "", Charts.MUTED, i == 0);
                }
                break;
            }
            default: { // Cash flow: this month in, out, and what is left.
                card.views.setTextViewText(R.id.widget_title, card.text(TITLES[kind]) + " · " + data.monthLabel);
                card.value(card.signed("", data.net, currency), 24);
                card.warnCurrencies(data.monthUnconverted);
                double most = Math.max(Math.max(data.income, data.expenses), 0.01);
                boolean bars = card.barRowsLeft() >= 2;
                if (!bars && card.rowsLeft() < 2) {
                    if (!card.hidden) card.sub(new SpannableStringBuilder(card.signed("", data.income, currency))
                            .append("  ").append(card.signed("", -data.expenses, currency)));
                    break;
                }
                card.row(card.text("In ").trim(), card.money(data.income, currency), Charts.GREEN, true);
                if (bars) card.bar(data.income / most, -1, Charts.GREEN);
                card.row(card.text("Out ").trim(), card.money(data.expenses, currency), Charts.RED, true);
                if (bars) card.bar(data.expenses / most, -1, Charts.RED);
                break;
            }
        }
    }

    /** The recorded line, and that it stops at a day and leaves debts out. */
    private static void history(Card card, WidgetData data) {
        if (card.hidden) {
            card.note(card.text("Tap to open the app"));
            return;
        }
        // The line is what the note is about, so neither appears without room for both.
        if (dayOf(data.recordedDate) == null || data.series.size() < 2 || card.left < 32 + 16 * card.textScale) return;
        if (card.note(card.text("Chart through {0}, not counting debts").replace("{0}", shortDay(card.context, data.recordedDate)))) {
            card.chart(data.series);
        }
    }

    private static void mover(Card card, String name, double percent, double pnl, String currency, boolean first) {
        SpannableStringBuilder value = new SpannableStringBuilder();
        append(value, WidgetData.percent(percent, 1), toneOf(percent));
        append(value, "  " + card.signed("", pnl, currency), Charts.MUTED);
        card.row(name, value, Charts.MUTED, first);
    }

    private static int toneOf(double value) {
        return value > 0 ? Charts.GREEN : value < 0 ? Charts.RED : Charts.MUTED;
    }

    private static void append(SpannableStringBuilder text, String part, int color) {
        int start = text.length();
        text.append(part);
        text.setSpan(new ForegroundColorSpan(color), start, text.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
    }

    private static java.time.LocalDate dayOf(String iso) {
        try {
            return java.time.LocalDate.parse(iso);
        } catch (RuntimeException e) {
            return null;
        }
    }

    /** "28 dez.": day and month in the order and words of the app's language. */
    private static String shortDay(Context context, String iso) {
        java.time.LocalDate day = dayOf(iso);
        if (day == null) return iso;
        java.util.Locale locale = java.util.Locale.forLanguageTag(LocalText.language(context));
        return day.format(java.time.format.DateTimeFormatter.ofPattern(
                // "28 dez.", without the "de" that would take the room of a name.
                android.text.format.DateFormat.getBestDateTimePattern(locale, "dMMM").replace(" 'de' ", " "), locale));
    }

    /** "October 2026" from the site's ISO date, in the phone's time zone. */
    private static String monthOf(Context context, String iso) {
        try {
            return java.time.Instant.parse(iso).atZone(java.time.ZoneId.systemDefault())
                    .format(java.time.format.DateTimeFormatter.ofPattern("MMM yyyy", java.util.Locale.forLanguageTag(LocalText.language(context))));
        } catch (RuntimeException e) {
            return "";
        }
    }

    /** A donut with the total above it and a legend of names and shares beside it. */
    private static void donut(Card card, List<String> names, List<Double> values, int other,
                              String currency, String empty, List<String> unconverted) {
        double total = 0;
        for (double v : values) total += v;
        card.value(card.money(total, currency), 20);
        card.warnCurrencies(unconverted);
        int fit = card.legendLinesLeft();
        int[] colors = new int[values.size()];
        for (int i = 0; i < colors.length; i++) colors[i] = Charts.sliceColor(i, i == other);
        int size = Math.round(Math.min(card.left - 6, card.widthDp / 2f - 20));
        boolean drawn = size >= 34;
        TextPaint paint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        paint.setTextSize(12 * card.density * card.textScale);
        float room = (card.widthDp - 28 - (drawn ? size : 0) - 14) * card.density;
        int named = Math.min(colors.length, fit);
        SpannableStringBuilder legend = new SpannableStringBuilder();
        for (int i = 0; i < named; i++) {
            if (i > 0) legend.append("\n");
            append(legend, "● ", colors[i]);
            String share = total > 0 ? "  " + WidgetData.percent(100 * values.get(i) / total, 0).replace("+", "") : "";
            // The last line that fits says how many are not named.
            if (i == named - 1 && named < colors.length) share += "  +" + (colors.length - named);
            // A long name is shortened, never its share.
            legend.append(TextUtils.ellipsize(names.get(i), paint, room - paint.measureText("● " + share) - 4 * card.density, TextUtils.TruncateAt.END));
            append(legend, share, Charts.MUTED);
        }
        if (colors.length == 0 && fit > 0) legend.append(card.text(empty));
        card.views.setInt(R.id.widget_legend, "setMaxLines", Math.max(1, fit));
        card.views.setTextViewText(R.id.widget_legend, legend);
        if (!drawn) return;
        card.views.setViewVisibility(R.id.widget_chart, View.VISIBLE);
        card.views.setImageViewBitmap(R.id.widget_chart, Charts.donut(values, colors, Math.round(size * card.density), card.density));
    }

    /** "+1 234,00 €" in green or "−56,00 €" in red, after an optional label. Hidden, not even the sign. */
    static CharSequence signed(String label, double value, String currency, boolean hidden) {
        SpannableStringBuilder text = new SpannableStringBuilder(label);
        String amount = WidgetData.money(Math.abs(value), currency, hidden);
        if (hidden) append(text, amount, Charts.MUTED);
        else append(text, value > 0 ? "+" + amount : value < 0 ? "−" + amount : amount, toneOf(value));
        return text;
    }

    /** `incomplete`: a figure above is short and there was no room to say of what. */
    private static CharSequence status(Context context, WidgetData data, String problem, boolean incomplete) {
        if (!incomplete) return status(context, data, problem);
        // The time alone when all is well: both words and it do not fit a narrow widget.
        String rest = problem == null ? timeOf(data) : status(context, data, problem);
        SpannableStringBuilder text = new SpannableStringBuilder();
        append(text, LocalText.text(context, "Incomplete"), Charts.AMBER);
        return text.append(" · ").append(rest);
    }

    /** The time alone for today's figures; the date too once they are older. */
    private static String timeOf(WidgetData data) {
        return DateUtils.formatSameDayTime(data.readAt, System.currentTimeMillis(),
                java.text.DateFormat.SHORT, java.text.DateFormat.SHORT).toString();
    }

    private static String status(Context context, WidgetData data, String problem) {
        String when = data == null ? null : timeOf(data);
        if (WidgetData.PROBLEM_NO_ADDRESS.equals(problem)) return LocalText.text(context, "Open the app to connect");
        if (WidgetData.PROBLEM_LOGIN.equals(problem)) return LocalText.text(context, "Open the app and log in");
        if (WidgetData.PROBLEM_OFFLINE.equals(problem)) {
            return when == null ? LocalText.text(context, "Can't reach the computer") : LocalText.text(context, "Offline · figures from ") + when;
        }
        return when == null ? LocalText.text(context, "Loading…") : LocalText.text(context, "Updated ") + when;
    }

    private static PendingIntent openPage(Context context, String path, int kind) {
        Intent intent = new Intent(context, MainActivity.class)
                .setAction(MainActivity.ACTION_OPEN_PAGE)
                .putExtra(MainActivity.EXTRA_PATH, path)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(context, 100 + kind, intent,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    /**
     * What a tap on a row opens. Mutable because each row fills it in; the
     * intent names its component, which Android requires of a mutable one.
     */
    private static PendingIntent rowTemplate(Context context) {
        Intent intent = new Intent(context, MainActivity.class)
                .setAction(MainActivity.ACTION_OPEN_PAGE)
                .putExtra(MainActivity.EXTRA_PATH, "/investments")
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(context, 150, intent,
                PendingIntent.FLAG_MUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static PendingIntent refresh(Context context, Class<?> provider, int kind) {
        Intent intent = new Intent(context, provider).setAction(ACTION_REFRESH);
        return PendingIntent.getBroadcast(context, 200 + kind, intent,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }
}
